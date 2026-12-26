//! Full-throttle net acceleration calibrated to a stock, naturally aspirated
//! Suzuki Alto L (HA36S, CVT) owner's video-timed run. The figures are tuning
//! targets, not certified vehicle performance.
//! https://minkara.carview.co.jp/userid/929835/blog/44842959/

pub const TOP_SPEED: f64 = 120. / 3.6;

// Speed in m/s and net acceleration in m/s².
const ACCELERATION: [(f64, f64); 5] = [
    (0., 3.4),
    (60. / 3.6, 2.25),
    (80. / 3.6, 1.289),
    (100. / 3.6, 1.035),
    (TOP_SPEED, 0.381),
];

pub fn powered_speed(mut speed: f64, limit: f64, mut seconds: f64) -> f64 {
    let limit = limit.min(TOP_SPEED);
    if speed >= limit || seconds <= 0. {
        return speed.min(limit);
    }

    if speed < 0. {
        let launch_acceleration = ACCELERATION[0].1;
        let time_to_zero = -speed / launch_acceleration;
        if seconds <= time_to_zero {
            return speed + launch_acceleration * seconds;
        }
        seconds -= time_to_zero;
        speed = 0.;
    }

    for pair in ACCELERATION.windows(2) {
        let (lower, lower_acceleration) = pair[0];
        let (upper, upper_acceleration) = pair[1];
        if speed >= upper {
            continue;
        }
        // Integrate dv/dt = a(v) exactly within each linear segment.
        let falloff = (lower_acceleration - upper_acceleration) / (upper - lower);
        let end = upper.min(limit);
        let acceleration = lower_acceleration - falloff * (speed - lower);
        let end_acceleration = lower_acceleration - falloff * (end - lower);
        let time_to_end = (acceleration / end_acceleration).ln() / falloff;
        if seconds <= time_to_end {
            let velocity_gain = acceleration * -(-falloff * seconds).exp_m1() / falloff;
            return (speed + velocity_gain).min(end);
        }
        if end == limit {
            return limit;
        }
        seconds -= time_to_end;
        speed = end;
    }
    limit
}
