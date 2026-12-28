//! Browser simulation. Built separately from the Laravel host by resources/build-wasm.mjs.
//! The JS caller owns lesson state. Each step operates on one complete scratch frame.
mod lesson;
mod powertrain;
use powertrain::{TOP_SPEED, powered_speed};
use std::cell::RefCell;

const UTURN: u32 = 11;
const ETC: u32 = 10;
const RURAL: u32 = 9;
const ARROW_JUNCTION_HALF_WIDTH: f64 = 4.5;
const W: f64 = 0.78;
const L: f64 = 1.8;
const LOCK: f64 = 540.;
const KEYBOARD_LOW_RATE: f64 = 180.;
const KEYBOARD_HIGH_RATE: f64 = 360.;
const MAX_CENTERING_RATE: f64 = 180.;
const SERVICE_BRAKE: f64 = 4.752;
const MOUSE_RATE: f64 = 364.5;
const WHEELBASE: f64 = 2.16;

const _: () = assert!(size_of::<Vehicle>() == 15 * size_of::<f64>());
const _: () = assert!(size_of::<Player>() == 11 * size_of::<f64>());

fn approach(value: f64, goal: f64, amount: f64) -> f64 {
    value + (goal - value).clamp(-amount, amount)
}

#[derive(Default)]
struct Toll {
    entry: f64,
    exit: f64,
    center: f64,
    half_width: f64,
    straight_end: f64,
    fork: f64,
}

#[unsafe(no_mangle)]
extern "C" fn configure_toll(
    entry: f64,
    exit: f64,
    center: f64,
    half_width: f64,
    straight_end: f64,
    fork: f64,
) {
    FRAME.with_borrow_mut(|f| {
        f.road.toll = Toll {
            entry,
            exit,
            center,
            half_width,
            straight_end,
            fork,
        }
    });
}

#[derive(Default)]
struct Uturn {
    lane_width: f64,
    cross_half_width: f64,
    pocket_start: f64,
    pocket_full: f64,
    stop_line: f64,
    side_stop_offset: f64,
    queue_gap: f64,
}

impl Uturn {
    fn extra_width(&self, z: f64) -> f64 {
        if z < 0. {
            return 0.;
        }
        self.lane_width
            * ((self.pocket_start - z) / (self.pocket_start - self.pocket_full)).clamp(0., 1.)
    }
}

#[unsafe(no_mangle)]
extern "C" fn configure_uturn(
    lane_width: f64,
    cross_half_width: f64,
    pocket_start: f64,
    pocket_full: f64,
    stop_line: f64,
    side_stop_offset: f64,
    queue_gap: f64,
) {
    FRAME.with_borrow_mut(|f| {
        f.road.uturn = Uturn {
            lane_width,
            cross_half_width,
            pocket_start,
            pocket_full,
            stop_line,
            side_stop_offset,
            queue_gap,
        }
    });
}

#[derive(Default)]
struct Road {
    toll: Toll,
    uturn: Uturn,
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
    fn contains(&self, pose: Pose, branch: f64, junction: u32) -> bool {
        let Pose { x, z, heading } = pose;
        if junction == UTURN {
            let road = &self.uturn;
            let width = heading.cos().abs() * W + heading.sin().abs() * L;
            let depth = heading.cos().abs() * L + heading.sin().abs() * W;
            let half = 2. * road.lane_width;
            // The widened approach meets the cross street, so use the narrower
            // edge only when the footprint reaches the road beyond the junction.
            let extra = if z - depth >= -road.cross_half_width {
                road.extra_width((z + depth).max(0.))
            } else {
                0.
            };
            return (x - width > -half - extra && x + width < half && z.abs() < 65.)
                || (z.abs() + depth < road.cross_half_width && x.abs() < 45.);
        }
        if junction == ETC {
            let p = &self.toll;
            let width = heading.cos().abs() * W + heading.sin().abs() * L;
            let depth = heading.cos().abs() * L + heading.sin().abs() * W;
            let in_plaza = z - depth <= p.entry && z + depth >= p.exit;
            // The fork is the finish line. Block its center island before
            // scoring, using the toll lanes' width at the mouth of each ramp.
            let divided = in_plaza || z - depth <= p.fork;
            return z < self.start - depth
                && x.abs() + width < p.center + p.half_width
                && (!divided || x.abs() - width > p.center - p.half_width);
        }
        if junction == RURAL {
            return x.abs() < self.lane - W && z > self.end + L && z < self.start - L;
        }
        if junction > 0 {
            let extra = if junction >= 4 { 3. } else { 0. };
            return (x.abs() < ARROW_JUNCTION_HALF_WIDTH + extra - W && z.abs() < 100. - L)
                || (z.abs() < 3. + extra - W && x.abs() < 65. - L);
        }
        let offset = (z - self.exit).abs();
        // The optional eastbound arm ends at the existing garden wall.
        (branch.is_finite()
            && (0. ..11.85 - L).contains(&x)
            && (z - branch).abs() < self.lane - W)
            || (x > self.left + W && x <= self.right && offset < self.depth / 2. - W)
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
    route: f64, // ±1 through, ±2 right. Positive approaches from the south.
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
    rebound: f64,
}

#[derive(Default)]
struct Frame {
    road: Road,
    cars: Vec<Vehicle>,
    player: Player,
    driver: [f64; 3],
    mouse: [f64; 2],
}
thread_local! { static FRAME: RefCell<Frame> = RefCell::default(); }

#[unsafe(no_mangle)]
extern "C" fn constants() -> *const f64 {
    static VALUES: [f64; 6] = [
        L,
        W,
        LOCK,
        KEYBOARD_LOW_RATE,
        MAX_CENTERING_RATE,
        KEYBOARD_HIGH_RATE,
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
            toll: Toll::default(),
            uturn: Uturn::default(),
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
extern "C" fn keyboard_steering_rate(speed: f64, low_steering_speed: bool) -> f64 {
    let base = if low_steering_speed { KEYBOARD_LOW_RATE } else { KEYBOARD_HIGH_RATE };
    let kmh = speed.abs() * 3.6;
    if kmh <= 40. {
        base
    } else if kmh <= 80. {
        base * 0.5
    } else {
        base * 0.25
    }
}

// Shared by the physics step and the steering meter. Speed is in m/s.
#[unsafe(no_mangle)]
extern "C" fn centering_rate(speed: f64, angle: f64) -> f64 {
    let v = speed.abs().min(5.);
    let gap = angle.abs().min(LOCK);
    // Normalize at 18 km/h and full lock. A square-root tail reaches zero in finite time.
    let speed_factor = 1.2 * v / (v + 1.);
    let angle_factor = (1.1 * gap / (gap + LOCK * 0.1)).sqrt();
    MAX_CENTERING_RATE * speed_factor * angle_factor
}

#[unsafe(no_mangle)]
extern "C" fn mouse(turn: f64, mut angle: f64, dt: f64, mut rate: f64) -> *const f64 {
    let target = turn.clamp(-1., 1.) * LOCK;
    // Short integration steps keep the ramp and braking consistent at 30, 60 and 144 Hz.
    let steps = (dt * 720.).ceil().clamp(1., 720.) as u32;
    let h = dt.max(0.) / f64::from(steps);
    for _ in 0..steps {
        let error = target - angle;
        let direction = error.signum();
        let gap = error.abs();
        let fraction = (gap / LOCK).min(1.);
        // v² = 2ad gives a constant braking rate as the remaining distance shrinks.
        let limit = MOUSE_RATE * fraction.sqrt();
        let accel = 300. + 1500. * fraction;
        // Discard motion away from the target when the driver reverses direction.
        let initial = (direction * rate).clamp(0., limit);
        let ramp = h.min((limit - initial) / accel);
        let speed = (initial + accel * ramp).min(limit);
        let travel = (initial + speed) * ramp * 0.5 + limit * (h - ramp);
        if gap <= travel + 1e-9 {
            angle = target;
            rate = 0.;
            break;
        }
        angle += direction * travel;
        rate = direction * speed;
    }
    FRAME.with_borrow_mut(|frame| {
        frame.mouse = [angle / LOCK, rate];
        frame.mouse.as_ptr()
    })
}

impl Pose {
    // Project onto both pairs of local axes, including turning traffic.
    fn intersects(self, other: Pose, margin: f64) -> bool {
        let dx = self.x - other.x;
        let dz = self.z - other.z;
        let (s, c) = (self.heading - other.heading).sin_cos();
        let across = W * (1. + c.abs()) + L * s.abs() + margin;
        let along = L * (1. + c.abs()) + W * s.abs() + margin;
        [self.heading, other.heading].into_iter().all(|angle| {
            let (sin, cos) = angle.sin_cos();
            (dx * cos - dz * sin).abs() < across && (dx * sin + dz * cos).abs() < along
        })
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
    // The following driver notices a closing gap late, then brakes for real.
    // Never clamp travel to the gap: the ordinary collision solver owns contact.
    fn follow_student(&mut self, player: &Player, dt: f64, expects_pass: bool) -> f64 {
        let gap = self.pose.z - player.pose.z - 2. * L;
        let old = self.speed;
        let lead = player.speed.max(0.);
        let desired_gap = 1.6 + 0.60 * lead;
        // Once the driver reacts, finish matching speed without restarting
        // the reaction timer as the braking-distance threshold shrinks.
        let closing = if self.wait > 0. {
            old > lead
        } else {
            old > lead + 0.03 && gap < 2. + old * 1.15
        };
        let target = if lead == 0. && old == 0. {
            0.
        } else if closing {
            self.wait += dt;
            // Expecting the student to proceed delays recognition, but a
            // continuing loss of speed still triggers braking.
            let reaction = if expects_pass { 1.22 } else { 0.94 };
            if self.wait < reaction { old } else { lead }
        } else {
            self.wait = 0.;
            (lead + (gap - desired_gap) * 0.55).clamp(0., self.cruise)
        };
        self.speed = if target < old {
            approach(old, target, self.deceleration * dt)
        } else {
            powered_speed(old, target, dt)
        };
        self.braking = (self.speed < old || self.speed == 0.) as u8 as f64;
        self.action = Action::Follow as u8 as f64;
        (old + self.speed) * 0.5 * dt
    }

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

impl Vehicle {
    fn junction_motion(&mut self, player: &Player, phase: u32, dt: f64) -> Pose {
        let sign = self.route.signum();
        // East/west traffic uses the two lanes on its left. Once released,
        // a vehicle already in motion continues through the intersection.
        if self.route.abs() == 3. {
            let old = self.speed;
            if phase == RURAL {
                // Each pair starts together when the student's nose enters its stop zone.
                let line = self.pose.z + 3.4 + sign * 1.15;
                if old > 0. || player.pose.z - L <= line + 2. {
                    self.speed = self.cruise;
                }
                self.action = Action::Cruise as u8 as f64;
                let mut next = self.pose;
                next.x += sign * self.speed * dt;
                return next;
            }
            if matches!(phase, 3 | 5) || old > 0. {
                self.speed = approach(old, self.cruise, dt * 1.7);
            }
            self.braking = (self.speed == 0.) as u8 as f64;
            self.action = Action::Cruise as u8 as f64;
            let mut next = self.pose;
            next.x += sign * (old + self.speed) * 0.5 * dt;
            return next;
        }
        let turn = self.route.abs() == 2.;
        let mut target = self.cruise;
        let mut clearance = f64::INFINITY;
        let old = self.speed;
        let z = self.pose.z * sign;
        if phase >= 4 && sign < 0. && z >= 11. + L {
            clearance = z - 11. - L - 0.35;
        } else if phase < 4 && z >= 8. + L && phase != 3 && phase != self.route.abs() as u32 {
            clearance = z - 8. - L - 0.35;
        }
        // Follow a merging vehicle without accelerating through its rear bumper.
        if sign > 0. && z > 5. && (self.pose.x - player.pose.x).abs() < 1.8 {
            let ahead = z - player.pose.z;
            if ahead > 0. {
                let gap = ahead - 2. * L;
                target = target.min(((gap - 1.8) / 1.35).max(0.));
            }
        }
        target = target.min((2. * 3. * clearance.max(0.)).sqrt());
        self.speed = approach(
            old,
            target,
            dt * if target < old { self.deceleration } else { 1.7 },
        );
        let distance = ((old + self.speed) * 0.5 * dt).min(clearance.max(0.));
        if clearance <= distance + 1e-8 {
            self.speed = 0.;
        }
        self.braking = (self.speed < old || self.speed == 0.) as u8 as f64;
        self.action = if self.braking > 0. {
            Action::Follow
        } else {
            Action::Cruise
        } as u8 as f64;
        let mut next = self.pose;
        if !turn || z - distance >= 5. {
            next.z -= sign * distance;
        } else {
            // Quarter-circle from the central lane to the left side of the exit.
            const R: f64 = 6.5;
            self.wait += distance - (z - 5.).max(0.);
            let arc = self.wait.min(R * std::f64::consts::FRAC_PI_2);
            let angle = arc / R;
            next.x = sign * (R * (1. - angle.cos()) + self.wait - arc);
            next.z = sign * (5. - R * angle.sin());
            next.heading = if sign > 0. {
                -angle
            } else {
                std::f64::consts::PI - angle
            };
        }
        next
    }
}

impl Frame {
    fn uturn_traffic(&mut self, flow: u32, dt: f64) {
        let road = &self.road.uturn;
        let radius = road.lane_width;
        let return_lane = radius * 1.5;
        let arc_length = radius * std::f64::consts::FRAC_PI_2;
        for (i, car) in self.cars.iter_mut().enumerate() {
            let from_right = i < 3;
            let green = flow == if from_right { 2 } else { 1 };
            let cross_start = 2. * radius + road.side_stop_offset + L + 0.2
                + i as f64 * road.queue_gap;
            let opposite_start = road.stop_line + L + 0.2 + if i == 5 { road.queue_gap } else { 0. };
            // A released platoon clears the junction on a light change. Recycle it
            // from beyond the far end of its approach after its green has ended.
            let previous = car.wait;
            if car.pose.z >= 73. {
                if !green {
                    car.wait = if from_right {
                        -(49. - cross_start + i as f64 * road.queue_gap)
                    } else {
                        -(72. - road.stop_line - L - 0.2)
                    };
                }
            } else if green || car.wait > 0. {
                car.wait += car.cruise * dt;
            } else if car.wait < 0. {
                car.wait = (car.wait + car.cruise * dt).min(0.);
            }
            car.speed = if car.wait > previous { car.cruise } else { 0. };
            car.braking = (car.wait == 0. && !green) as u8 as f64;
            car.action = Action::Cruise as u8 as f64;
            let next = if from_right {
                let to_arc = cross_start - (return_lane + radius);
                let turn_distance = (car.wait - to_arc).max(0.);
                let angle = turn_distance.min(arc_length) / radius;
                Pose {
                    x: cross_start - car.wait.min(to_arc) - radius * angle.sin(),
                    z: radius * (1.5 - angle.cos()) + (turn_distance - arc_length).max(0.),
                    heading: std::f64::consts::FRAC_PI_2 + angle,
                }
            } else {
                Pose {
                    x: if i == 3 { radius / 2. } else { return_lane },
                    z: car.wait - opposite_start,
                    heading: std::f64::consts::PI,
                }
            };
            if self.player.pose.intersects(next, 0.) {
                car.pose = car
                    .pose
                    .before_contact(next, |p| self.player.pose.intersects(p, 0.));
                self.player.impact(i);
                return;
            }
            car.pose = next;
        }
    }

    fn junction_traffic(&mut self, phase: u32, dt: f64) {
        for i in 0..self.cars.len() {
            let mut car = self.cars[i];
            let next = car.junction_motion(&self.player, phase, dt);
            if self.player.pose.intersects(next, 0.) {
                car.pose = car
                    .pose
                    .before_contact(next, |p| self.player.pose.intersects(p, 0.));
                self.player.impact(i);
                self.cars[i] = car;
                return;
            }
            car.pose = next;
            self.cars[i] = car;
        }
    }
}

impl Frame {
    fn traffic(&mut self, parked: usize, stage: u32, dt: f64, expects_pass: bool) {
        let player = &mut self.player;
        for vehicle in &mut self.cars {
            if vehicle.contact != 0. && !player.pose.intersects(vehicle.pose, 0.1) {
                vehicle.contact = 0.;
            }
        }
        for i in parked..self.cars.len() {
            let mut car = self.cars[i];
            let direction = -car.pose.heading.cos();
            let distance = if car.route == 4. {
                // The leader can accelerate toward a higher target during early amber.
                let old = car.speed;
                if old > car.cruise {
                    car.speed = approach(old, car.cruise, 1.2 * dt);
                } else if player.speed > 0. || old > 0. {
                    car.speed = powered_speed(old, car.cruise, dt);
                }
                car.action = Action::Cruise as u8 as f64;
                (old + car.speed) * 0.5 * dt
            } else if car.route == 5. {
                car.follow_student(player, dt, expects_pass)
            } else {
                car.motion(
                    player,
                    &self.road,
                    &self.cars[parked..],
                    stage,
                    direction,
                    dt,
                )
            };
            let mut next = car.pose;
            next.z += direction * distance;
            if car.route == 4. {
                next.z = next.z.max(self.road.end);
                if next.z == self.road.end {
                    car.speed = 0.;
                }
            }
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

struct DriveStep {
    stage: u32,
    pedals: u32,
    turn: f64,
    low_steering_speed: bool,
    mouse: f64,
    branch: f64,
    junction: u32,
    dt: f64,
}

impl Player {
    fn impact(&mut self, index: usize) {
        self.speed = 0.;
        self.throttle = 0.;
        self.obstacle = index as f64;
        self.rebound = 0.;
    }

    fn drive(&mut self, road: &Road, cars: &[Vehicle], step: DriveStep) {
        let DriveStep {
            stage,
            pedals,
            turn,
            low_steering_speed,
            mouse,
            branch,
            junction,
            dt,
        } = step;
        if pedals != 1 {
            self.throttle = 0.;
        }
        let bouncing = self.rebound != 0.;
        self.speed = match pedals {
            _ if bouncing => 0.,
            4 => approach(self.speed, 0., SERVICE_BRAKE * dt),
            3 => approach(self.speed, 0., 13. * dt),
            2 if self.speed <= 0. && (junction != ETC || stage == 0) => {
                approach(self.speed, -2., 2. * dt)
            }
            1 => {
                // Ease in the digital pedal. Model a small gasoline car with
                // stronger low-speed pull that tapers as road speed rises.
                const PEDAL_RAMP_SECONDS: f64 = 0.35;
                let pressure = ((self.throttle + dt / 2.) / PEDAL_RAMP_SECONDS).min(1.);
                self.throttle = (self.throttle + dt).min(PEDAL_RAMP_SECONDS);
                let pedal = 0.4 + 0.6 * pressure;
                powered_speed(self.speed, TOP_SPEED, pedal * dt)
            }
            _ => approach(self.speed, 0., 1.3 * dt),
        };
        let wheel = if mouse.is_finite() {
            mouse.clamp(-1., 1.) * LOCK
        } else if turn != 0. {
            let rate = keyboard_steering_rate(self.speed, low_steering_speed);
            approach(self.steering, turn * LOCK, rate * dt)
        } else if self.speed != 0. {
            approach(
                self.steering,
                0.,
                centering_rate(self.speed, self.steering) * dt,
            )
        } else {
            self.steering
        };
        let tyre = ((self.steering + wheel) / 2. / 15.).to_radians();
        let curvature = tyre.tan() / WHEELBASE;
        let curvature = if self.speed != 0. {
            // Bound yaw by tyre grip as speed rises.
            let limit = 8. / self.speed.powi(2);
            curvature.clamp(-limit, limit)
        } else {
            curvature
        };
        let heading = self.pose.heading + self.speed * dt * curvature;
        self.forward_x = -heading.sin();
        self.forward_z = -heading.cos();
        // Integrate the short recoil separately from powered driving and lesson progress.
        let travel = if bouncing {
            let initial = self.rebound;
            self.rebound = approach(initial, 0., 9. * dt);
            (initial + self.rebound) * 0.5 * dt.min(initial.abs() / 9.)
        } else {
            self.speed * dt
        };
        let next = Pose {
            x: self.pose.x + self.forward_x * travel,
            z: self.pose.z + self.forward_z * travel,
            heading,
        };
        if let Some(i) = cars.iter().position(|v| next.intersects(v.pose, 0.)) {
            self.pose = self
                .pose
                .before_contact(next, |p| p.intersects(cars[i].pose, 0.));
            self.impact(i);
        } else if road.contains(next, branch, junction) {
            self.pose = next;
        } else if bouncing {
            // A second edge at a corner must not start another bounce.
            self.rebound = 0.;
        } else if self.speed != 0. && road.contains(self.pose, branch, junction) {
            self.pose = self
                .pose
                .before_contact(next, |p| !road.contains(p, branch, junction));
            self.curb = self.speed;
            let distance = (0.025 + self.speed.abs() * 0.025).min(0.16);
            self.rebound = -self.speed.signum() * (2. * 9. * distance).sqrt();
            self.speed = 0.;
            self.throttle = 0.;
        } else {
            self.speed = 0.;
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
    low_steering_speed: bool,
    mouse: f64,
    dt: f64,
    rebound: f64,
    branch: f64,
    phase: u32,
    expects_pass: bool,
    uturn_flow: u32,
) -> *const Player {
    FRAME.with_borrow_mut(|f| {
        f.player = Player {
            pose: Pose { x, z, heading },
            speed,
            steering,
            throttle,
            obstacle: -1.,
            rebound,
            ..Player::default()
        };
        // 4 holds opposing traffic until the approach trigger, 5 releases both lanes.
        if phase == UTURN {
            f.uturn_traffic(uturn_flow, dt);
        } else if phase > 0 {
            if !matches!(phase, 4 | ETC) {
                let signal = match phase {
                    RURAL => RURAL,
                    5 => 1,
                    6 => 3,
                    7 => 4, // Opposing stop, cross street still red.
                    8 => 5, // Opposing stop, cross street released.
                    _ => phase - 1,
                };
                f.junction_traffic(signal, dt);
            }
        } else {
            f.traffic(parked, stage, dt, expects_pass);
        }
        if f.player.obstacle < 0. {
            f.player.drive(
                &f.road,
                &f.cars,
                DriveStep {
                    stage,
                    pedals,
                    turn,
                    low_steering_speed,
                    mouse,
                    branch,
                    junction: phase,
                    dt,
                },
            );
        }
        &raw const f.player
    })
}
