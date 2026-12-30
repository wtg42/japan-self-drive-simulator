//! Stateless lesson rules. JS supplies one snapshot after the vehicle step, so
//! restarting, cloning or alternating lessons never shares simulation history.
use super::{ARROW_JUNCTION_HALF_WIDTH, FRAME, L, Player, Road, W};
use std::cell::RefCell;

const RED: f64 = 0.;
const GREEN: f64 = 1.;
const YELLOW: f64 = 2.;
const FLASHING: f64 = 3.;
const STRAIGHT: f64 = 1.;
const RIGHT: f64 = 2.;
const CYCLE: f64 = 64.;
const ZEBRA_CLEARANCE: f64 = 4.325 + 2. * L;
// Far edge of the zebra crossing in junction.glb (-5.52 - 2.35/2).
const ARROW_FAR_ZEBRA_EDGE: f64 = -6.695;
const CROSSING: f64 = 10.43;
const LAST: f64 = 24.5;

// Event and per-item reason codes are localized by the JS adapter.
#[repr(u8)]
#[derive(Clone, Copy)]
enum Event {
    StopExit = 1,
    StoppedExit,
    LookBoth,
    NearMoving,
    FarMoving,
    TurnedRight,
    TurnedLeft,
    OffLane,
    GapClear,
    WrongDirection,
    OffStraight,
    ReadArrow,
    WaitGreen,
    NoStop,
    WrongArrow,
    NoGreen,
    Proceed,
    StartLane,
    EarlyChange,
    NoIndicator,
    NoLook,
    UnsafeGap,
    MissedChange,
    NoQueueStop,
    ReadQueue,
    WrongLane,
    EarlyRight,
    OncomingLane,
    ArrowOnly,
    MissedRight,
    OffExit,
    RedEntry,
    AmberEntry,
    NoPocket,
    NoTurnSignal,
    Blocked,
    CutAcross,
    YieldWalker,
    OffWideExit,
    HitWalker,
    StoppedBeyond,
    UnsafeAmber,
    RuralSpeed,
    RuralMiss,
    RuralStopped,
    RuralLook,
    RuralYield,
    TollWrong,
    TollEntry,
    TollSpeed,
    TollExit,
    TollOpen,
    TollChoose,
    UturnSignal,
    UturnSpeed,
    UturnYield,
    UturnLane,
    UturnPocket,
    UturnNoArrow,
}
use Event::*;

// All transfer records contain only f64. See lesson-engine.js for the matching order.
#[repr(C)]
#[derive(Default)]
struct Traffic {
    x: f64,
    z: f64,
    speed: f64,
    route: f64,
    cruise: f64,
    queue: f64,
    near: f64,
    far: f64,
    braking: f64,
}
#[repr(C)]
#[derive(Default)]
struct Lesson {
    stage: f64,
    stopped: f64,
    distance: f64,
    left: f64,
    right: f64,
    joining: f64,
    crossed: f64,
    turn: f64,
    far_gap: f64,
    elapsed: f64,
    phase: f64,
    arrow: f64,
    entry: f64,
    looking: f64,
    recent: f64,
    entered: f64,
    danger: f64,
    committed: f64,
    wave: f64,
    line: f64,
    failed: f64,
    checks: [f64; 8],
    reasons: [f64; 8],
    event: f64,
    opposing: f64,
    cross: f64,
    walk: f64,
    blocked: f64,
    hit: f64,
    walkers: [[f64; 6]; 4],
    spawn: [[f64; 4]; 3],
    follower_expects_pass: f64,
    early_amber: f64,
}
const _: () = assert!(size_of::<Lesson>() == 81 * 8 && size_of::<Traffic>() == 9 * 8);
thread_local! {
    static STATE: RefCell<Lesson> = RefCell::default();
    static TRAFFIC: RefCell<Vec<Traffic>> = RefCell::default();
}
#[unsafe(no_mangle)]
extern "C" fn lesson_traffic(count: usize, parked: usize) -> *mut Traffic {
    TRAFFIC.with_borrow_mut(|v| {
        v.resize_with(count, Traffic::default);
        // The vehicle step already owns these poses. JS supplies only the
        // queue and gap tracking flags, plus any detached vehicles still tracked.
        FRAME.with_borrow(|f| {
            for (out, car) in v.iter_mut().zip(f.cars.iter().skip(parked)) {
                out.x = car.pose.x;
                out.z = car.pose.z;
                out.speed = car.speed;
                out.route = car.route;
                out.cruise = car.cruise;
                out.braking = car.braking;
            }
        });
        v.as_mut_ptr()
    })
}
#[unsafe(no_mangle)]
extern "C" fn lesson_state() -> *mut Lesson {
    STATE.with_borrow_mut(|s| {
        *s = Lesson::default();
        &raw mut *s
    })
}

#[unsafe(no_mangle)]
extern "C" fn merge_pending(stage: u32, crashed: bool, tracked: bool, braking: bool) -> bool {
    tracked && !crashed && stage != 3 && (stage == 1 || braking)
}

// One bit per objective. A bit absent from both masks is still untested.
// Return passed, failed and total in ten-bit fields (up to nine items).
#[unsafe(no_mangle)]
extern "C" fn lesson_points(
    stage: u32,
    crashed: bool,
    collision: bool,
    pending: bool,
    count: u32,
    mut passed: u32,
    mut failed: u32,
) -> u32 {
    if count == 3 {
        passed = ((1 << stage.min(3)) - 1) & !failed;
        if crashed {
            failed |= 7 & !passed;
        }
        if pending {
            failed &= !2;
            passed &= !2;
        }
    }
    let safety = 1 << count.min(8);
    if crashed || collision {
        failed |= safety;
    } else if stage == 3 {
        passed |= safety;
    }
    passed | (failed << 10) | (passed.count_ones() << 20)
}

struct Tick<'a> {
    p: &'a Player,
    road: &'a Road,
    dt: f64,
    look_left: bool,
    look_right: bool,
    indicator: bool,
}
impl Tick<'_> {
    fn edge(&self) -> f64 {
        self.p.forward_x.abs() * L + self.p.forward_z.abs() * W
    }
}

impl Lesson {
    fn notify(&mut self, e: Event) {
        self.event = e as u8 as f64;
    }
    fn fail(&mut self, e: Event) {
        let bit = 1u32 << self.stage as u32;
        if self.failed as u32 & bit == 0 {
            self.failed = (self.failed as u32 | bit) as f64;
            self.notify(e);
        }
    }
    fn assess(&mut self, i: usize, pass: bool, e: Event) {
        if self.checks[i] >= 0. {
            return;
        }
        self.checks[i] = pass as u8 as f64;
        if !pass {
            self.reasons[i] = e as u8 as f64;
            self.notify(e);
        }
    }
    fn parking(&mut self, t: &Tick, cars: &mut [Traffic]) {
        let (p, r) = (t.p, t.road);
        let nose = p.pose.x - p.pose.heading.sin() * L;
        let edge = nose.max(p.pose.x + W);
        if self.stage == 0. {
            if edge > r.stop + 0.06 {
                self.fail(StopExit);
                self.stage = 1.;
                return;
            }
            let at_line = nose > r.stop - 1.1
                && p.forward_x > 0.87
                && (p.pose.z - r.exit).abs() < r.width / 2. - 0.6;
            self.stopped = if at_line && p.speed == 0. {
                self.stopped + t.dt
            } else {
                0.
            };
            if self.stopped >= 1. {
                self.stage = 1.;
                self.notify(StoppedExit);
            }
            return;
        }
        if self.stage == 1. && self.joining == 0. && p.speed == 0. {
            if t.look_left {
                self.left = 1.;
            }
            if t.look_right {
                self.right = 1.;
            }
        }
        let looked = self.left != 0. && self.right != 0.;
        let enter = self.stage == 1. && self.joining == 0. && edge >= -r.lane + 0.08;
        let center = self.stage == 1. && self.crossed == 0. && nose >= 0.;
        if enter || center {
            for v in cars.iter_mut().filter(|v| v.speed != 0.) {
                let far = v.x > 0.;
                let upstream = (v.z - r.exit) * if far { -1. } else { 1. };
                if (-5.0..=14.0).contains(&upstream) {
                    if far {
                        v.far = 1.;
                    } else if enter && looked {
                        v.near = 1.;
                    }
                }
            }
            if enter {
                self.joining = 1.;
                if !looked {
                    self.fail(LookBoth);
                } else if cars.iter().any(|v| v.near != 0.) {
                    self.fail(NearMoving);
                }
            }
            if center {
                self.crossed = 1.;
            }
            self.far_gap = (!cars.iter().any(|v| v.far != 0.)) as u8 as f64;
        }
        if self.joining != 0. && cars.iter().any(|v| v.near != 0. || v.far != 0.) {
            let waiting = cars.iter().any(|v| v.near != 0.);
            for v in cars.iter_mut().filter(|v| v.speed == 0.) {
                v.near = 0.;
                v.far = 0.;
            }
            self.far_gap = (!cars.iter().any(|v| v.far != 0.)) as u8 as f64;
            if waiting && !cars.iter().any(|v| v.near != 0.) {
                self.failed = (self.failed as u32 & !2) as f64;
                self.notify(GapClear);
            }
        }
        let right = if self.stage == 1. {
            p.forward_z > 0.
        } else {
            self.turn == RIGHT
        };
        let sign = if right { 1. } else { -1. };
        let lateral = sign * p.pose.x;
        let moving = lateral >= W - 0.1
            && lateral <= r.lane - W + 0.08
            && sign * p.forward_z > 0.94
            && p.speed > 0.;
        if self.stage == 1. && moving {
            self.turn = if right { RIGHT } else { 1. };
            if right && self.far_gap == 0. && looked {
                for v in cars.iter_mut().filter(|v| v.far != 0.) {
                    v.near = 1.;
                }
                self.failed = (self.failed as u32 | 2) as f64;
                self.notify(FarMoving);
            }
            for v in cars {
                v.far = 0.;
            }
            self.stage = 2.;
            if self.failed as u32 & 2 == 0 {
                self.notify(if right { TurnedRight } else { TurnedLeft });
            }
        } else if self.stage == 2. {
            if moving {
                self.distance += sign * p.forward_z * p.speed * t.dt;
                if self.distance >= 18. {
                    self.stage = 3.;
                }
            } else if lateral <= W - 0.1 {
                self.fail(OffLane);
            }
        }
    }

    fn uturn(&mut self, t: &Tick, d: f64, cars: &[Traffic]) {
        let pose = t.p.pose;
        let road = &t.road.uturn;
        if self.stage == 0. && d <= 0. {
            self.assess(5, self.arrow == RIGHT, UturnNoArrow);
            self.assess(
                4,
                pose.x - t.edge() >= -road.lane_width && pose.x + t.edge() <= 0.,
                UturnPocket,
            );
        }
        let turned_right = pose.heading.sin() < -0.15;
        // A driver can turn soon after the stop line and return without
        // reaching the centre of the intersection.
        if self.stage == 0. && (pose.z < -0.6 || (d <= 0. && turned_right)) {
            self.assess(0, t.indicator, UturnSignal);
            self.assess(1, t.p.speed.abs() <= 15. / 3.6, UturnSpeed);
            let side_line = 2. * road.lane_width + road.side_stop_offset;
            let clear = cars.iter().enumerate().all(|(i, car)| {
                if car.z >= 10. {
                    return true;
                }
                if i < 3 {
                    car.x - L >= side_line && (car.speed == 0. || self.cross != GREEN)
                } else {
                    self.arrow != STRAIGHT && car.z + L <= -road.stop_line
                }
            });
            self.assess(2, clear, UturnYield);
            self.stage = 2.;
        }
        if self.stage == 2. {
            let lane = road.lane_width;
            let cross = road.cross_half_width;
            let lateral = t.edge();
            let min_x = pose.x - lateral;
            let max_x = pose.x + lateral;
            let depth = pose.heading.cos().abs() * L + pose.heading.sin().abs() * W;
            // The zebra crossing ends 1.3 m before the stop line on this arm.
            let cleared = pose.z - depth >= road.stop_line - 1.3;
            let reversed = pose.heading.cos() < -0.9;
            // Both return lanes share the same direction. Crossing their divider
            // while straightening must not leave a completed U-turn running.
            let in_lane = min_x >= 0. && max_x <= 2. * lane;

            // Finish once the whole car has returned beyond the zebra crossing.
            if cleared && reversed && in_lane && t.p.speed >= 0. {
                self.assess(3, true, UturnLane);
                self.stage = 3.;
            } else if (cleared && reversed && max_x <= 0.)
                || pose.z >= cross + 4. * lane
                || pose.z < -(cross + L + lane)
                || pose.x.abs() > 3. * lane
            {
                self.assess(3, false, UturnLane);
                self.stage = 3.;
            }
        }
    }

    fn toll(&mut self, t: &Tick, lane: f64) {
        let plaza = &t.road.toll;
        let pose = t.p.pose;
        let depth = t.p.forward_z.abs() * L + t.p.forward_x.abs() * W;
        let front = pose.z - depth;
        let slow = t.p.speed.abs() <= 20. / 3.6;
        let aligned = (pose.x - lane).abs() + t.edge() <= plaza.half_width;
        if self.stage == 0. && front <= plaza.entry {
            self.assess(0, aligned, TollWrong);
            if !aligned {
                self.stage = 3.;
                return;
            }
            self.assess(1, slow, TollEntry);
            self.stage = 1.;
        }
        if self.stage == 1. {
            if self.entered == 0. && pose.z <= plaza.entry - 4. {
                self.entered = 1.;
                self.notify(TollOpen);
            }
            if pose.z + depth < plaza.exit {
                self.assess(2, true, TollSpeed);
                self.stage = 2.;
            } else if !slow {
                self.assess(2, false, TollSpeed);
            }
        }
        if self.stage == 2. {
            if front > plaza.straight_end {
                if !aligned || t.p.forward_z > -0.94 {
                    self.assess(3, false, TollExit);
                }
                return;
            }
            if self.checks[3] < 0. {
                self.assess(3, true, TollExit);
                self.notify(TollChoose);
            }
            if front <= plaza.fork {
                self.stage = 3.;
            }
        }
    }

    fn rural(&mut self, t: &Tick, d: f64, cars: &[Traffic]) {
        if t.p.speed.abs() > 30. / 3.6 {
            self.assess(6, false, RuralSpeed);
        }
        if self.stage == 2. {
            if d <= 0. {
                self.assess(6, true, RuralSpeed);
                self.stage = 3.;
            }
            return;
        }
        let first = self.stage as usize * 3;
        if d < 0. {
            // Only traffic at this crossing counts. Its rear must clear our path.
            let clear = cars
                .iter()
                .filter(|v| (v.z - self.line).abs() < 6.)
                .all(|v| (v.x - t.p.pose.x) * v.route.signum() > L + t.edge());
            self.assess(first, false, RuralMiss);
            self.assess(first + 1, false, RuralLook);
            self.assess(first + 2, clear, RuralYield);
            self.stage += 1.;
            self.stopped = 0.;
            self.left = 0.;
            self.right = 0.;
            self.looking = 0.;
            return;
        }
        let stopped = d <= 2.
            && t.p.speed == 0.
            && t.p.rebound == 0.
            && t.p.forward_z < -0.94
            && t.p.pose.x + t.edge() <= 0.;
        if self.checks[first] < 0. {
            self.stopped = if stopped { self.stopped + t.dt } else { 0. };
            if self.stopped >= 3. - 1e-9 {
                self.stopped = 3.;
                self.assess(first, true, RuralMiss);
                self.notify(RuralStopped);
            }
            return;
        }
        // Signed continuous dwell, so a key tap or pressing Q+E cannot count.
        self.looking = match (stopped, t.look_left, t.look_right) {
            (true, true, false) => self.looking.max(0.) + t.dt,
            (true, false, true) => self.looking.min(0.) - t.dt,
            _ => 0.,
        };
        if self.looking >= 0.25 - 1e-9 {
            self.left = 1.;
        }
        if self.looking <= -0.25 + 1e-9 {
            self.right = 1.;
        }
        if self.left != 0. && self.right != 0. {
            self.assess(first + 1, true, RuralLook);
        }
    }

    fn lights(&mut self, dt: f64, arrows: bool) {
        if self.stage == 0. && arrows {
            return;
        }
        self.elapsed += dt;
        // Following the leader at the lesson limit, the first green ends
        // roughly 37 m or 11 m from the stop line. Later green cycles last 12 s.
        // Arrow exercises still wait four seconds after the initial stop.
        let time = self.elapsed
            + 1e-9
            + if arrows {
                -4.
            } else if self.early_amber != 0. {
                12. - 6.65
            } else {
                12. - 8.95
            };
        self.phase = RED;
        self.arrow = 0.;
        if time < 0. {
            return;
        }
        if arrows {
            let c = time % 27.;
            if c < 8. {
                self.arrow = STRAIGHT;
            } else if (12.0..20.0).contains(&c) {
                self.arrow = RIGHT;
            } else if c < 11. || (20.0..23.0).contains(&c) {
                self.phase = YELLOW;
            }
        } else {
            let c = time % 21.;
            if c < 12. {
                self.phase = GREEN;
            } else if c < 15. {
                self.phase = YELLOW;
            }
        }
    }
    fn straight(&mut self, t: &Tick, d: f64, arrows: bool) {
        let p = t.p;
        let lane = if arrows {
            // The two approach lanes are centred at -3 (through) and 0 (right).
            (p.pose.x + 3.).abs() + t.edge() <= 1.5
        } else {
            let half = t.road.lane / 2.;
            (p.pose.x + half).abs() <= half - W + 0.08
        };
        let aligned = p.forward_z < -0.94;
        let previous = self.phase;
        if arrows || self.elapsed > 0. || p.speed > 0. {
            self.lights(t.dt, arrows);
        }
        if !arrows && previous == GREEN && self.phase == YELLOW && self.stage < 2. {
            // Sample once at onset. Re-evaluating at the stripe would excuse
            // every late entry, including drivers who could have stopped.
            let speed = p.speed.max(0.);
            self.committed = (speed > 0.
                && d < speed * 0.7 + speed * speed / (2. * super::SERVICE_BRAKE))
                as u8 as f64;
        }
        // The follower makes a separate prediction at amber onset. Stopping
        // cancels the player's permission to proceed, not that prediction.
        if !arrows && previous == GREEN && self.phase == YELLOW {
            self.follower_expects_pass = if d >= 0. && self.stage < 2. && p.throttle > 0. {
                self.committed
            } else {
                0.
            };
        }
        if self.phase != YELLOW || d <= -ZEBRA_CLEARANCE {
            self.follower_expects_pass = 0.;
        }
        if !arrows && d >= 0. && p.speed == 0. {
            self.committed = 0.;
        }
        let allowed =
            !arrows && (self.phase == GREEN || (self.phase == YELLOW && self.committed != 0.));
        if self.stage == 0. {
            self.stopped = if (0.0..=2.0).contains(&d) && lane && aligned && p.speed == 0. {
                self.stopped + t.dt
            } else {
                0.
            };
            if self.stopped >= 1. - 1e-9 {
                self.stage = 1.;
                self.notify(if arrows { ReadArrow } else { WaitGreen });
            } else if d < 0. {
                // Waiting far back until green does not earn the early stop point.
                if !allowed || self.early_amber != 0. {
                    self.fail(NoStop);
                }
                self.stage = 1.;
            }
        }
        if self.stage == 1. && d < 0. {
            self.entry = if !arrows && self.phase == YELLOW {
                YELLOW
            } else {
                self.arrow
            };
            if arrows && self.arrow != STRAIGHT {
                self.fail(WrongArrow);
            } else if !arrows && !allowed {
                self.fail(if self.phase == YELLOW {
                    UnsafeAmber
                } else {
                    NoGreen
                });
            } else {
                self.notify(Proceed);
            }
            self.stage = 2.;
        }
        if self.stage == 2. {
            // Keep the yellow crossing provisional until clear of the zebra.
            if !arrows && self.entry == YELLOW {
                if d <= -ZEBRA_CLEARANCE {
                    self.entry = 0.;
                } else if d < 0. && p.speed == 0. && self.failed as u32 & 2 == 0 {
                    self.failed = (self.failed as u32 | 2) as f64;
                    self.notify(StoppedBeyond);
                }
            }
            if arrows && p.pose.x.abs() >= ARROW_JUNCTION_HALF_WIDTH {
                self.fail(WrongDirection);
                if self.entry != RIGHT {
                    self.failed = (self.failed as u32 | 2) as f64;
                }
                self.stage = 3.;
            } else {
                if !lane {
                    self.fail(OffStraight);
                }
                if aligned && p.speed > 0. && (lane || arrows) {
                    self.distance = self.distance.max(self.line + L - p.pose.z);
                    let rear_z = p.pose.z + p.forward_z.abs() * L + p.forward_x.abs() * W;
                    if self.distance >= 18. && (!arrows || rear_z <= ARROW_FAR_ZEBRA_EDGE) {
                        self.stage = 3.;
                    }
                }
            }
        }
    }
    fn lane_change(&mut self, t: &Tick, d: f64, pocket: bool, follower: Option<&Traffic>) {
        let p = t.p;
        if self.entered == 0. {
            self.looking = if t.look_right && !t.look_left {
                self.looking + t.dt
            } else {
                0.
            };
            self.recent = if self.looking >= 0.35 {
                5.
            } else {
                (self.recent - t.dt).max(0.)
            };
            if d <= 59. {
                self.assess(
                    0,
                    (p.pose.x + 3.).abs() <= 0.72 && p.forward_z < -0.94,
                    StartLane,
                );
            }
            if p.pose.x + t.edge() >= -1.5 || d < 0. {
                self.entered = 1.;
                self.assess(0, false, EarlyChange);
                self.assess(1, t.indicator, NoIndicator);
                self.assess(2, self.recent > 0., NoLook);
            }
        }
        if self.entered != 0. && self.checks[3] < 0. {
            if let Some(v) = follower {
                let gap = v.z - p.pose.z;
                if gap > -5. && gap < 6. + (v.speed - p.speed).max(0.) * 1.2 {
                    self.danger = 1.;
                }
            }
            if pocket || d < 0. {
                self.assess(
                    3,
                    pocket && self.danger == 0. && d > 0.,
                    if self.danger != 0. {
                        UnsafeGap
                    } else {
                        MissedChange
                    },
                );
            }
        }
    }
    fn arrow_right(&mut self, t: &Tick, d: f64, cars: &[Traffic]) {
        let p = t.p;
        let (x, z) = (p.pose.x, p.pose.z);
        let pocket = x.abs() <= 0.72;
        self.lights(t.dt, true);
        if self.stage == 0. {
            let follower = cars.iter().find(|v| v.route == 2.);
            self.lane_change(t, d, pocket, follower);
            let queued = follower.is_some_and(|v| {
                v.speed == 0.
                    && (v.z - 10.15).abs() < 0.1
                    && (2. * L..=2. * L + 3.).contains(&(z - v.z))
            });
            self.stopped =
                if p.speed == 0. && pocket && p.forward_z < -0.94 && d >= 0. && (d <= 2. || queued)
                {
                    self.stopped + t.dt
                } else {
                    0.
                };
            if self.stopped >= 1. - 1e-9 || d < 0. {
                self.assess(4, d >= 0., NoQueueStop);
                self.stage = 1.;
                if d >= 0. {
                    self.notify(ReadQueue);
                }
            }
        }
        if self.stage == 1. && d < 0. {
            self.entry = self.arrow;
            self.assess(
                5,
                pocket && self.arrow == RIGHT,
                if pocket { EarlyRight } else { WrongLane },
            );
            self.stage = 2.;
        }
        if self.stage == 2. {
            // During the turn the car can still straddle the side street's
            // centerline. Judge its lane once the rear clears the main road.
            if x - t.edge() >= ARROW_JUNCTION_HALF_WIDTH && z >= 0. {
                self.assess(6, false, OncomingLane);
            }
            if z < -5. || x < -5. || x >= 10. {
                if x < 10. && self.checks[5] == 1. {
                    self.checks[5] = 0.;
                    self.reasons[5] = ArrowOnly as u8 as f64;
                }
                self.assess(
                    6,
                    x >= 10. && p.forward_x > 0.94 && (z + 1.5).abs() <= 0.8,
                    if x < 10. { MissedRight } else { OffExit },
                );
                self.stage = 3.;
            }
        }
    }
    fn pedestrians(&mut self, time: f64) {
        let routes = [
            (CROSSING, -1., 5.4, 0.88),
            (CROSSING + 0.67, 1., 6.4, 1.17),
            (CROSSING - 0.67, -1., 8.5, 1.25),
            (CROSSING, -1., 10.5, 1.26),
        ];
        for (i, (x, dir, start, speed)) in routes.into_iter().enumerate() {
            let returning = i == 0 && time > CYCLE - 6.;
            let progress = ((if returning { time - CYCLE } else { time }) - start) * speed;
            let until = if i == 0 {
                (CYCLE - time) * returning as u8 as f64
            } else {
                start - 1. - time
            };
            let sidewalk = 1.35
                * if until > 0. {
                    -until
                } else {
                    (progress - 13.2).max(0.) / speed
                };
            let wait = !returning && (i == 0 || time >= start - 1.) && progress < 12.9;
            self.walkers[i] = [
                x + sidewalk.abs(),
                dir * (progress.clamp(0., 13.2) - 6.6),
                dir,
                sidewalk,
                (sidewalk.abs() < 7.) as u8 as f64,
                wait as u8 as f64,
            ];
        }
    }
    fn staggered(&mut self, t: &Tick, d: f64, cars: &mut [Traffic]) {
        fn phase(time: f64) -> f64 {
            if time < 27. {
                GREEN
            } else if time < 30. {
                YELLOW
            } else {
                RED
            }
        }
        self.elapsed += t.dt;
        let time = (self.elapsed + 1e-9) % CYCLE;
        let next = phase(time);
        if next == YELLOW && self.phase == GREEN {
            let speed = t.p.speed.max(0.);
            self.committed = (speed > 0. && d < speed * 0.7 + speed * speed / 8.) as u8 as f64;
        }
        let reset = next == GREEN && self.phase == RED;
        self.phase = next;
        self.cross = phase((time + CYCLE / 2.) % CYCLE);
        self.opposing = if time < 21. {
            GREEN
        } else if time < 24. {
            YELLOW
        } else {
            RED
        };
        self.walk = if time < 17. {
            GREEN
        } else if time < 21. {
            FLASHING
        } else {
            RED
        };
        if self.elapsed >= 6. && self.wave == 0. {
            self.wave = 1.;
            for (i, (x, arrival)) in [(3., 18.9), (6., 21.), (3., LAST)].into_iter().enumerate() {
                self.spawn[i] = [
                    x,
                    (self.elapsed - arrival) * 5.8,
                    5.8,
                    (arrival == LAST) as u8 as f64,
                ];
            }
        }
        for v in cars {
            if v.route.abs() == 3. {
                if reset {
                    v.x = -v.route.signum() * (16. + v.z.abs());
                    v.speed = 0.;
                    v.braking = 1.;
                }
            } else if v.z > 94. {
                // The previous leader becomes the tail after the stopped car takes its place.
                if v.queue != 0. {
                    v.z = (time - CYCLE - LAST) * v.cruise;
                } else {
                    v.z -= CYCLE * v.cruise;
                }
            }
        }
        self.pedestrians(time);
    }
    fn green_right(&mut self, t: &Tick, d: f64, cars: &mut [Traffic]) {
        let p = t.p;
        let (x, z) = (p.pose.x, p.pose.z);
        if self.elapsed > 0. || d <= 8. {
            self.staggered(t, d, cars);
        }
        if self.stage == 0. {
            let pocket = x.abs() <= 0.72;
            self.lane_change(t, d, pocket, None);
            if d >= 0. {
                return;
            }
            let allowed = self.phase == GREEN || (self.phase == YELLOW && self.committed != 0.);
            let reason = if !allowed {
                if self.phase == RED {
                    RedEntry
                } else {
                    AmberEntry
                }
            } else if !pocket {
                NoPocket
            } else {
                NoTurnSignal
            };
            self.assess(4, allowed && pocket && t.indicator, reason);
            self.stage = 1.;
        }
        let depth = p.forward_z.abs() * L + p.forward_x.abs() * W;
        for v in cars.iter_mut().filter(|v| v.route.abs() == 3.) {
            let gap = (x - v.x) * v.route.signum() - t.edge() - L;
            if v.speed > 0. && (0.0..3.0).contains(&gap) && (z - v.z).abs() < depth + W {
                v.speed = 0.;
                v.braking = 1.;
                self.blocked = 1.;
                self.checks[4] = 0.;
                self.reasons[4] = Blocked as u8 as f64;
                self.stage = 3.;
                return;
            }
        }
        let edge = x + t.edge();
        if self.stage == 1. && edge >= 3. - W {
            let blocked = cars
                .iter()
                .any(|v| v.route.abs() != 3. && v.z - L < 6. && v.z + L + v.speed * 3. >= -6.);
            self.assess(5, !blocked, CutAcross);
            self.stage = 2.;
        }
        if self.stage == 2. && edge >= CROSSING - 2.35 / 2. {
            self.assess(6, !self.walkers.iter().any(|w| w[5] != 0.), YieldWalker);
        }
        for &[wx, wz, _, _, visible, _] in &self.walkers {
            let (dx, dz) = (wx - x, wz - z);
            if visible != 0.
                && (dx * p.forward_x + dz * p.forward_z).abs() <= L + 0.22
                && (dx * p.forward_z - dz * p.forward_x).abs() <= W + 0.22
            {
                self.hit = 1.;
                self.notify(HitWalker);
                return;
            }
        }
        if x > 8. && z > -0.7 {
            self.assess(7, false, OncomingLane);
        }
        if z < -7.5 || x < -8. || x >= 13. {
            let aligned =
                p.forward_x > 0.94 && ((z + 1.5).abs() <= 0.72 || (z + 4.5).abs() <= 0.72);
            self.assess(
                7,
                x >= 13. && aligned,
                if x < 13. { MissedRight } else { OffWideExit },
            );
            self.stage = 3.;
        }
    }
}

#[unsafe(no_mangle)]
extern "C" fn initial_walkers() -> *const f64 {
    STATE.with_borrow_mut(|s| {
        s.pedestrians(0.);
        // Hidden walkers wait at their starting curb until the approach trigger.
        for w in &mut s.walkers[1..] {
            w[0] -= w[3].abs();
            w[3] = 0.;
        }
        s.walkers[0].as_ptr()
    })
}
#[unsafe(no_mangle)]
extern "C" fn line_distance(z: f64, line: f64, heading: f64) -> f64 {
    z - line - L * heading.cos().abs() - W * heading.sin().abs()
}

// Called immediately after step, before another player can replace FRAME.
#[unsafe(no_mangle)]
extern "C" fn advance_lesson(
    id: u32,
    dt: f64,
    look_left: bool,
    look_right: bool,
    indicator: bool,
    lane: f64,
) {
    FRAME.with_borrow(|f| {
        STATE.with_borrow_mut(|s| {
            TRAFFIC.with_borrow_mut(|cars| {
                let t = Tick {
                    p: &f.player,
                    road: &f.road,
                    dt,
                    look_left,
                    look_right,
                    indicator,
                };
                let d = line_distance(t.p.pose.z, s.line, t.p.pose.heading);
                match id {
                    0 => s.parking(&t, cars),
                    1 | 2 => s.straight(&t, d, id == 2),
                    3 => s.arrow_right(&t, d, cars),
                    4 => s.green_right(&t, d, cars),
                    5 => s.rural(&t, d, cars),
                    6 => s.toll(&t, lane),
                    7 => s.uturn(&t, d, cars),
                    _ => unreachable!(),
                }
            })
        })
    });
}
