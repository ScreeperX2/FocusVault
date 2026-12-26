use chrono::{DateTime, Datelike, Local, Timelike};
use serde::{Deserialize, Serialize};

pub const MIN_DAILY_STUDY_MINUTES: u32 = 180;

/// 0 = Mon, 1 = Tue, 2 = Wed, 3 = Thu, 4 = Fri, 5 = Sat, 6 = Sun
pub fn default_all_days() -> Vec<u8> {
    vec![0, 1, 2, 3, 4, 5, 6]
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ScheduleWindow {
    pub id: String,
    pub label: String,
    /// Minutes since 00:00 local time (e.g., 17:30 = 1050)
    pub start_minute: u16,
    /// Minutes since 00:00 local time (e.g., 20:30 = 1230). Must be > start_minute.
    pub end_minute: u16,
    pub enabled: bool,
    /// Days of week (0 = Mon .. 5 = Sat, 6 = Sun)
    #[serde(default = "default_all_days")]
    pub days: Vec<u8>,
}

impl ScheduleWindow {
    pub fn duration_minutes(&self) -> u32 {
        if self.end_minute > self.start_minute {
            (self.end_minute - self.start_minute) as u32
        } else {
            0
        }
    }

    pub fn applies_to_day(&self, weekday_mon0: u8) -> bool {
        if self.days.is_empty() {
            return true;
        }
        self.days.contains(&weekday_mon0)
    }

    pub fn contains_day_minute(&self, weekday_mon0: u8, minute_of_day: u16) -> bool {
        self.enabled
            && self.applies_to_day(weekday_mon0)
            && minute_of_day >= self.start_minute
            && minute_of_day < self.end_minute
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScheduleConfig {
    pub windows: Vec<ScheduleWindow>,
    pub min_daily_minutes: u32,
}

impl Default for ScheduleConfig {
    fn default() -> Self {
        Self {
            windows: vec![
                ScheduleWindow {
                    id: "primary-board-session".to_string(),
                    label: "Evening Board Exam Focus".to_string(),
                    start_minute: 17 * 60 + 30, // 5:30 PM
                    end_minute: 20 * 60 + 30,   // 8:30 PM
                    enabled: true,
                    days: default_all_days(),
                },
                ScheduleWindow {
                    id: "weekend-afternoon-batch".to_string(),
                    label: "Weekend Extra Batch".to_string(),
                    start_minute: 14 * 60 + 30, // 2:30 PM
                    end_minute: 16 * 60 + 30,   // 4:30 PM
                    enabled: true,
                    days: vec![5, 6], // Saturday & Sunday
                },
            ],
            min_daily_minutes: MIN_DAILY_STUDY_MINUTES,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActiveWindowStatus {
    pub is_active: bool,
    pub active_window: Option<ScheduleWindow>,
    pub remaining_seconds: u64,
    pub seconds_until_next: u64,
    pub next_window: Option<ScheduleWindow>,
    pub total_scheduled_minutes: u32,
}

pub fn evaluate_schedule(config: &ScheduleConfig, now: DateTime<Local>) -> ActiveWindowStatus {
    let today_wd = now.weekday().num_days_from_monday() as u8;
    let cur_min = (now.hour() * 60 + now.minute()) as u16;
    let cur_sec_in_min = now.second() as u64;
    let cur_total_secs = (cur_min as u64) * 60 + cur_sec_in_min;

    let total_scheduled_minutes: u32 = config
        .windows
        .iter()
        .filter(|w| w.enabled && w.applies_to_day(today_wd))
        .map(|w| w.duration_minutes())
        .sum();

    let mut active_window: Option<ScheduleWindow> = None;
    for w in &config.windows {
        if w.contains_day_minute(today_wd, cur_min) {
            match &active_window {
                Some(existing) if existing.end_minute >= w.end_minute => {}
                _ => active_window = Some(w.clone()),
            }
        }
    }

    if let Some(ref win) = active_window {
        let end_secs = (win.end_minute as u64) * 60;
        let remaining_seconds = end_secs.saturating_sub(cur_total_secs);
        return ActiveWindowStatus {
            is_active: true,
            active_window,
            remaining_seconds,
            seconds_until_next: 0,
            next_window: None,
            total_scheduled_minutes,
        };
    }

    // Find next upcoming window across the next 7 days
    let mut best_delta: Option<(u64, ScheduleWindow)> = None;
    for day_offset in 0..=7u64 {
        let wd = ((today_wd as u64 + day_offset) % 7) as u8;
        for w in config
            .windows
            .iter()
            .filter(|w| w.enabled && w.duration_minutes() > 0 && w.applies_to_day(wd))
        {
            let start_secs = (w.start_minute as u64) * 60;
            let delta = if day_offset == 0 {
                if start_secs > cur_total_secs {
                    start_secs - cur_total_secs
                } else {
                    continue;
                }
            } else {
                (day_offset * 86_400) - cur_total_secs + start_secs
            };
            match &best_delta {
                Some((best, _)) if *best <= delta => {}
                _ => best_delta = Some((delta, w.clone())),
            }
        }
    }

    let (seconds_until_next, next_window) = match best_delta {
        Some((d, w)) => (d, Some(w)),
        None => (0, None),
    };

    ActiveWindowStatus {
        is_active: false,
        active_window: None,
        remaining_seconds: 0,
        seconds_until_next,
        next_window,
        total_scheduled_minutes,
    }
}

/// Validates and applies a schedule update.
/// Rules:
/// 1. Every window must have valid bounds (end_minute > start_minute, <= 1440) and at least 1 day.
/// 2. Every day of the week (Mon..Sun) must have >= 180 minutes (3 hours) total enabled study time.
/// 3. If currently inside an active study window, the proposed schedule CANNOT shorten or cancel
///    the active session (must remain active right now and end at or after the active window's end).
pub fn validate_schedule_update(
    current: &ScheduleConfig,
    proposed_windows: &[ScheduleWindow],
    now: DateTime<Local>,
) -> Result<ScheduleConfig, String> {
    if proposed_windows.is_empty() {
        return Err("At least one daily study window is required.".to_string());
    }

    for w in proposed_windows {
        if w.end_minute > 1440 || w.start_minute >= w.end_minute {
            return Err(format!(
                "Invalid window '{}': end time must be after start time (same-day 00:00-24:00).",
                w.label
            ));
        }
        if w.days.is_empty() {
            return Err(format!(
                "Window '{}' must have at least one day of the week selected.",
                w.label
            ));
        }
    }

    let min_req = current.min_daily_minutes.max(30);
    const DAY_NAMES: [&str; 7] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    for wd in 0..7u8 {
        let day_total: u32 = proposed_windows
            .iter()
            .filter(|w| w.enabled && w.applies_to_day(wd))
            .map(|w| w.duration_minutes())
            .sum();
        if day_total < min_req {
            return Err(format!(
                "Study lock requires at least {} minutes on {}; proposed total is {} minutes.",
                min_req, DAY_NAMES[wd as usize], day_total
            ));
        }
    }

    let current_status = evaluate_schedule(current, now);
    if let Some(active_now) = current_status.active_window {
        let today_wd = now.weekday().num_days_from_monday() as u8;
        let cur_min = (now.hour() * 60 + now.minute()) as u16;
        let covers_remaining = proposed_windows.iter().any(|w| {
            w.enabled
                && w.applies_to_day(today_wd)
                && w.start_minute <= cur_min
                && w.end_minute >= active_now.end_minute
        });
        if !covers_remaining {
            return Err(format!(
                "Study session '{}' is currently active and strictly locked until {:02}:{:02}. Schedule changes cannot shorten or cancel an active window.",
                active_now.label,
                active_now.end_minute / 60,
                active_now.end_minute % 60
            ));
        }
    }

    Ok(ScheduleConfig {
        windows: proposed_windows.to_vec(),
        min_daily_minutes: min_req,
    })
}

pub const PRE_START_WARNING_SECS: u64 = 300;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SessionAlertEvent {
    PreStartWarning {
        label: String,
        start_minute: u16,
        minutes_left: u64,
    },
    SessionStarted {
        label: String,
        end_minute: u16,
    },
    SessionEnded {
        label: String,
    },
}

/// Tracks active/upcoming study lock transitions so the daemon fires
/// a 5-minute pre-start warning, session-start alert, and session-complete notification once per session.
#[derive(Debug, Default)]
pub struct SessionAlertTracker {
    was_active: bool,
    last_active_label: String,
    warned_key: Option<(u32, String, u16)>,
    started_key: Option<(u32, String, u16)>,
}

impl SessionAlertTracker {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn update(
        &mut self,
        status: &ActiveWindowStatus,
        now: DateTime<Local>,
    ) -> Option<SessionAlertEvent> {
        if status.is_active {
            let label = status
                .active_window
                .as_ref()
                .map(|w| w.label.clone())
                .unwrap_or_else(|| "Study Session".to_string());
            let start_min = status
                .active_window
                .as_ref()
                .map(|w| w.start_minute)
                .unwrap_or(0);
            let end_min = status
                .active_window
                .as_ref()
                .map(|w| w.end_minute)
                .unwrap_or(0);
            self.was_active = true;
            self.last_active_label = label.clone();

            let key = (now.ordinal(), label.clone(), start_min);
            if self.started_key.as_ref() != Some(&key) {
                self.started_key = Some(key);
                return Some(SessionAlertEvent::SessionStarted {
                    label,
                    end_minute: end_min,
                });
            }
            return None;
        }

        if self.was_active {
            self.was_active = false;
            let label = if self.last_active_label.trim().is_empty() {
                "Study Session".to_string()
            } else {
                std::mem::take(&mut self.last_active_label)
            };
            return Some(SessionAlertEvent::SessionEnded { label });
        }

        if let Some(ref next) = status.next_window {
            if status.seconds_until_next > 0 && status.seconds_until_next <= PRE_START_WARNING_SECS
            {
                let key = (now.ordinal(), next.id.clone(), next.start_minute);
                if self.warned_key.as_ref() != Some(&key) {
                    self.warned_key = Some(key);
                    let minutes_left = status.seconds_until_next.div_ceil(60).clamp(1, 5);
                    return Some(SessionAlertEvent::PreStartWarning {
                        label: next.label.clone(),
                        start_minute: next.start_minute,
                        minutes_left,
                    });
                }
            }
        }

        None
    }
}

#[cfg(test)]
mod alert_tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn test_prestart_warning_and_session_end_alerts() {
        let cfg = ScheduleConfig {
            windows: vec![ScheduleWindow {
                id: "s1".into(),
                label: "Board Prep".into(),
                start_minute: 17 * 60 + 30,
                end_minute: 20 * 60 + 30,
                enabled: true,
                days: default_all_days(),
            }],
            min_daily_minutes: 180,
        };
        let mut tracker = SessionAlertTracker::new();

        // 10 min before -> no alert
        let t_early = Local.with_ymd_and_hms(2026, 12, 25, 17, 20, 0).unwrap();
        assert_eq!(tracker.update(&evaluate_schedule(&cfg, t_early), t_early), None);

        // 5 min before -> PreStartWarning fires once
        let t_5m = Local.with_ymd_and_hms(2026, 12, 25, 17, 25, 0).unwrap();
        assert_eq!(
            tracker.update(&evaluate_schedule(&cfg, t_5m), t_5m),
            Some(SessionAlertEvent::PreStartWarning {
                label: "Board Prep".into(),
                start_minute: 17 * 60 + 30,
                minutes_left: 5,
            })
        );

        // 2 min before -> no duplicate warning
        let t_2m = Local.with_ymd_and_hms(2026, 12, 25, 17, 28, 0).unwrap();
        assert_eq!(tracker.update(&evaluate_schedule(&cfg, t_2m), t_2m), None);

        // Inside session -> SessionStarted fires once on entry
        let t_in = Local.with_ymd_and_hms(2026, 12, 25, 18, 0, 0).unwrap();
        assert_eq!(
            tracker.update(&evaluate_schedule(&cfg, t_in), t_in),
            Some(SessionAlertEvent::SessionStarted {
                label: "Board Prep".into(),
                end_minute: 20 * 60 + 30,
            })
        );
        let t_in2 = Local.with_ymd_and_hms(2026, 12, 25, 19, 0, 0).unwrap();
        assert_eq!(tracker.update(&evaluate_schedule(&cfg, t_in2), t_in2), None);

        // Session ends -> SessionEnded fires once
        let t_end = Local.with_ymd_and_hms(2026, 12, 25, 20, 30, 0).unwrap();
        assert_eq!(
            tracker.update(&evaluate_schedule(&cfg, t_end), t_end),
            Some(SessionAlertEvent::SessionEnded {
                label: "Board Prep".into(),
            })
        );
        assert_eq!(tracker.update(&evaluate_schedule(&cfg, t_end), t_end), None);
    }
}
