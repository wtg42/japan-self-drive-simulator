//! Browser simulation. Built separately from the Laravel host by resources/build-wasm.mjs.
//! The JS caller owns lesson state. Each step operates on one complete scratch frame.
use std::cell::RefCell;

const W: f64 = 0.78;
const L: f64 = 1.8;
const LOCK: f64 = 540.;
const KEYBOARD_RATE: f64 = 180.;
const KEYBOARD_COUNTER_RATE: f64 = KEYBOARD_RATE * 2.;
const CENTERING_RATE: f64 = 150.;
const MOUSE_RATE: f64 = 243.;

const _: () = assert!(size_of::<Vehicle>() == 14 * size_of::<f64>());
const _: () = assert!(size_of::<Player>() == 10 * size_of::<f64>());

fn approach(value: f64, goal: f64, amount: f64) -> f64 {
    value + (goal - value).clamp(-amount, amount)
}

#[derive(Default)]
struct Road {
    lane: f64,
    exit: f64,
    width: f64,
    left: f64,
    right: f64,
    depth: f64,
    stop: f64,
    start: f64,
    end: f64,
}

impl Road {
    fn contains(&self, x: f64, z: f64) -> bool {
        let offset = (z - self.exit).abs();
        (x > self.left + W && x <= self.right && offset < self.depth / 2. - W)
            || (x > self.right - 0.3 && x <= -self.lane / 2. && offset <= self.width / 2. - 0.35)
            || (x.abs() < self.lane - W && z > self.end + L && z < self.start - L)
    }
}

// All fields of the shared records are doubles, in the order used in drive-engine.js.
#[repr(C)]
#[derive(Default, Clone, Copy)]
struct Pose {
    x: f64,
    z: f64,
    heading: f64,
}

#[repr(C)]
#[derive(Default, Clone, Copy)]
struct Vehicle {
    pose: Pose,
    speed: f64,
    cruise: f64,
    yields: f64,
    emergency_gap: f64,
    deceleration: f64,
    wait: f64,
    passed_wait: f64,
    contact: f64,
    action: f64,
    braking: f64,
    wrapped: f64,
}

#[repr(C)]
#[derive(Default)]
struct Player {
    pose: Pose,
    speed: f64,
    steering: f64,
    throttle: f64,
    forward_x: f64,
    forward_z: f64,
    obstacle: f64,
    curb: f64,
}

#[derive(Default)]
struct Frame {
    road: Road,
    cars: Vec<Vehicle>,
    player: Player,
    driver: [f64; 3],
}
thread_local! { static FRAME: RefCell<Frame> = RefCell::default(); }

#[unsafe(no_mangle)]
extern "C" fn constants() -> *const f64 {
    static VALUES: [f64; 6] = [
        L,
        W,
        LOCK,
        KEYBOARD_RATE,
        CENTERING_RATE,
        KEYBOARD_COUNTER_RATE,
    ];
    VALUES.as_ptr()
}

// The caller supplies entropy, so tests can replay the same encounters.
#[unsafe(no_mangle)]
extern "C" fn driver(courtesy: f64, distance: f64, grip: f64) -> *const f64 {
    FRAME.with_borrow_mut(|f| {
        f.driver = [
            (courtesy < 0.5) as u8 as f64,
            0.5 + 4.5 * distance,
            4.8 + 3.4 * grip,
        ];
        f.driver.as_ptr()
    })
}

#[unsafe(no_mangle)]
extern "C" fn configure(
    lane: f64,
    exit: f64,
    width: f64,
    left: f64,
    right: f64,
    depth: f64,
    stop: f64,
    start: f64,
    end: f64,
) {
    FRAME.with_borrow_mut(|f| {
        f.road = Road {
            lane,
            exit,
            width,
            left,
            right,
            depth,
            stop,
            start,
            end,
        }
    });
}

#[unsafe(no_mangle)]
extern "C" fn prepare(count: usize) -> *mut Vehicle {
    FRAME.with_borrow_mut(|f| {
        f.cars.resize(count, Vehicle::default());
        f.cars.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
extern "C" fn mouse_rate(turn: f64, counter: bool) -> f64 {
    let fraction = turn.abs().min(1.);
    let base = if fraction <= 0.25 {
        81.
    } else if fraction <= 0.75 {
        81. + (fraction - 0.25) * (135. - 81.) / 0.5
    } else {
        135. + (fraction - 0.75) * (MOUSE_RATE - 135.) / 0.25
    };
    if counter { base * 2. } else { base }
}

#[unsafe(no_mangle)]
extern "C" fn mouse(turn: f64, angle: f64, dt: f64, counter: bool) -> f64 {
    let target = turn.clamp(-1., 1.) * LOCK;
    approach(angle, target, mouse_rate(turn, counter) * dt) / LOCK
}

impl Pose {
    // Separating axes for a rotated player and a road-aligned obstacle.
    fn intersects(self, other: Pose, margin: f64) -> bool {
        let dx = self.x - other.x;
        let dz = self.z - other.z;
        let (s, c) = self.heading.sin_cos();
        let across = W * (1. + c.abs()) + L * s.abs() + margin;
        let along = L * (1. + c.abs()) + W * s.abs() + margin;
        dx.abs() < across
            && dz.abs() < along
            && (dx * c - dz * s).abs() < across
            && (dx * s + dz * c).abs() < along
    }

    fn toward(self, next: Pose, t: f64) -> Pose {
        Pose {
            x: self.x + t * (next.x - self.x),
            z: self.z + t * (next.z - self.z),
            heading: self.heading + t * (next.heading - self.heading),
        }
    }

    fn before_contact(self, next: Pose, overlaps: impl Fn(Pose) -> bool) -> Pose {
        let (mut clear, mut blocked) = (0., 1.);
        while blocked - clear > 0.0001 {
            let t = (clear + blocked) / 2.;
            if overlaps(self.toward(next, t)) {
                blocked = t;
            } else {
                clear = t;
            }
        }
        self.toward(next, clear)
    }
}

#[repr(u8)]
enum Action {
    Cruise = 1,
    Emergency,
    Yield,
    Follow,
}

impl Vehicle {
    fn motion(
        &mut self,
        player: &Player,
        road: &Road,
        traffic: &[Vehicle],
        stage: u32,
        direction: f64,
        dt: f64,
    ) -> f64 {
        let (s, c) = player.pose.heading.sin_cos();
        let width = s.abs() * L + c.abs() * W;
        let length = c.abs() * L + s.abs() * W;
        let ahead = (player.pose.z - self.pose.z) * direction;
        let gap = ahead - L - length;
        let dx = self.pose.x - player.pose.x;
        let lateral = dx.abs() - width - W;
        let closing = -s * player.speed * dx.signum();
        let in_path = ahead > 0. && (lateral <= 0. || lateral < closing * 0.65);
        let at_exit = stage < 2
            && (player.pose.z - road.exit).abs() <= road.width / 2.
            && -s > 0.5
            && player.pose.x + width >= road.stop - 1.3
            && dx > 0.;
        let mut action = Action::Cruise;
        let mut target = self.cruise;
        let mut brake = 3.;
        if in_path && gap <= self.emergency_gap {
            action = Action::Emergency;
            target = 0.;
            brake = self.deceleration;
        } else if self.yields != 0.
            && self.passed_wait == 0.
            && gap <= 16.
            && gap > 0.
            && (at_exit || (in_path && c.abs() < 0.8))
        {
            action = Action::Yield;
            target = 0.;
            // Aim to stop 3.5 m short, subject to the individual braking limit.
            brake = if self.speed < 0.05 {
                self.deceleration
            } else {
                self.deceleration
                    .min(self.speed * self.speed / (2. * (gap - 3.5).max(0.01)))
            };
            if self.speed == 0. && !in_path {
                self.wait += dt;
                if self.wait >= 5. {
                    self.passed_wait = 1.;
                }
            }
        }
        let mut leader = if in_path && -c * direction > 0.8 {
            gap
        } else {
            f64::INFINITY
        };
        for other in traffic {
            let distance = (other.pose.z - self.pose.z) * direction;
            if other.pose.x == self.pose.x && distance > 0. {
                leader = leader.min(distance - 2. * L);
            }
        }
        let follow = ((leader - 1.5) / 1.2).max(0.);
        if follow < target {
            action = Action::Follow;
            target = follow;
            brake = self.deceleration;
        }
        let initial = self.speed;
        let rate = if target < initial { brake } else { 1.5 };
        self.speed = approach(initial, target, rate * dt);
        self.action = action as u8 as f64;
        self.braking = (self.speed < initial || self.speed == 0.) as u8 as f64;
        let changing = dt.min((initial - target).abs() / rate);
        self.speed * dt + (initial - self.speed) * changing / 2.
    }
}

impl Frame {
    fn traffic(&mut self, parked: usize, stage: u32, dt: f64) {
        let player = &mut self.player;
        for vehicle in &mut self.cars {
            if vehicle.contact != 0. && !player.pose.intersects(vehicle.pose, 0.1) {
                vehicle.contact = 0.;
            }
        }
        for i in parked..self.cars.len() {
            let mut car = self.cars[i];
            let direction = -car.pose.heading.cos();
            let distance = car.motion(
                player,
                &self.road,
                &self.cars[parked..],
                stage,
                direction,
                dt,
            );
            let mut next = car.pose;
            next.z += direction * distance;
            let wrapping = next.z < self.road.end || next.z > self.road.start;
            if next.z < self.road.end {
                next.z = self.road.start;
            }
            if next.z > self.road.start {
                next.z = self.road.end;
            }
            if (parked..self.cars.len()).any(|j| i != j && next.intersects(self.cars[j].pose, 0.)) {
                car.speed = 0.;
                car.braking = 1.;
            } else if player.pose.intersects(next, 0.) {
                if !wrapping {
                    if player.pose.intersects(car.pose, 0.) {
                        let (s, c) = player.pose.heading.sin_cos();
                        car.pose.z = player.pose.z
                            - direction
                                * (c.abs() * L + s.abs() * W + L + player.speed.abs() * dt + 0.01);
                    } else {
                        car.pose = car
                            .pose
                            .before_contact(next, |p| player.pose.intersects(p, 0.));
                    }
                    player.impact(i);
                    self.cars[i] = car;
                    return;
                }
            } else {
                car.pose = next;
                if wrapping {
                    car.wrapped = 1.;
                    car.wait = 0.;
                    car.passed_wait = 0.;
                }
            }
            self.cars[i] = car;
        }
    }
}

impl Player {
    fn impact(&mut self, index: usize) {
        self.speed = 0.;
        self.throttle = 0.;
        self.obstacle = index as f64;
    }

    fn drive(
        &mut self,
        road: &Road,
        cars: &[Vehicle],
        stage: u32,
        pedals: u32,
        turn: f64,
        key_counter: bool,
        mouse: f64,
        dt: f64,
    ) {
        let limit = if stage < 2 { 3.65 } else { 7.35 };
        if pedals != 1 {
            self.throttle = 0.;
        }
        self.speed = match pedals {
            3 => approach(self.speed, 0., 13. * dt),
            2 if self.speed > 0. => approach(self.speed, 0., 9. * dt),
            2 => approach(self.speed, -2., 2. * dt),
            1 => {
                let pressure = ((self.throttle + dt / 2.) / 0.75).min(1.);
                self.throttle = (self.throttle + dt).min(0.75);
                approach(self.speed, limit, (0.45 + 0.75 * pressure) * dt)
            }
            _ => approach(self.speed, 0., 1.3 * dt),
        };
        let wheel = if mouse.is_finite() {
            mouse.clamp(-1., 1.) * LOCK
        } else if turn != 0. {
            let rate = if key_counter {
                KEYBOARD_COUNTER_RATE
            } else {
                KEYBOARD_RATE
            };
            approach(self.steering, turn * LOCK, rate * dt)
        } else if self.speed != 0. {
            approach(self.steering, 0., CENTERING_RATE * dt)
        } else {
            self.steering
        };
        let tyre = ((self.steering + wheel) / 2. / 15.).to_radians();
        let heading = self.pose.heading + self.speed * dt * tyre.tan() / 2.16;
        self.forward_x = -heading.sin();
        self.forward_z = -heading.cos();
        let next = Pose {
            x: self.pose.x + self.forward_x * self.speed * dt,
            z: self.pose.z + self.forward_z * self.speed * dt,
            heading,
        };
        if let Some(i) = cars.iter().position(|v| next.intersects(v.pose, 0.)) {
            self.pose = self
                .pose
                .before_contact(next, |p| p.intersects(cars[i].pose, 0.));
            self.impact(i);
        } else if road.contains(next.x, next.z) {
            self.pose = next;
        } else {
            self.speed = 0.;
            self.curb = 1.;
        }
        if mouse.is_finite() || turn != 0. || self.speed != 0. {
            self.steering = wheel;
        }
    }
}

// Parked vehicles precede traffic in the input buffer, preserving contact priority.
#[unsafe(no_mangle)]
extern "C" fn step(
    parked: usize,
    x: f64,
    z: f64,
    heading: f64,
    speed: f64,
    steering: f64,
    throttle: f64,
    stage: u32,
    pedals: u32,
    turn: f64,
    key_counter: bool,
    mouse: f64,
    dt: f64,
) -> *const Player {
    FRAME.with_borrow_mut(|f| {
        f.player = Player {
            pose: Pose { x, z, heading },
            speed,
            steering,
            throttle,
            obstacle: -1.,
            ..Player::default()
        };
        f.traffic(parked, stage, dt);
        if f.player.obstacle < 0. {
            f.player.drive(
                &f.road,
                &f.cars,
                stage,
                pedals,
                turn,
                key_counter,
                mouse,
                dt,
            );
        }
        &raw const f.player
    })
}
