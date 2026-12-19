use chrono::{DateTime, Local, Timelike};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TimelineBucket {
    /// Label e.g. "17:30", "18:00"
    pub label: String,
    pub minute_of_day: u16,
    /// Focus intensity / allowed educational activity score (0..100)
    pub focus_score: u8,
    pub active_seconds: u32,
    pub allowed_hits: u32,
    pub blocked_hits: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppUsageStat {
    pub process_name: String,
    pub active_secs: u64,
    pub last_seen: String,
    pub times_blocked: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum MonitorEventKind {
    AllowedSite,
    DroppedSite,
    BlockedApp,
    SystemLock,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MonitorEvent {
    pub timestamp: String,
    pub target: String,
    pub kind: MonitorEventKind,
    pub rule_status: String,
    pub state_badge: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DailyUsageRecord {
    /// Calendar date "YYYY-MM-DD" — guarantees a fresh session log every day
    pub date: String,
    /// Unique daily session ID e.g. "FV-2026-12-18"
    pub session_id: String,
    pub first_seen_at: String,
    pub last_seen_at: String,
    /// Total time daemon observed PC active today
    pub total_pc_active_secs: u64,
    /// Total time elapsed inside active study windows today
    pub study_window_completed_secs: u64,
    pub goal_minutes: u32,
    pub blocked_app_events: u32,
    pub blocked_site_events: u32,
    pub allowed_site_requests: u32,
    pub timeline_buckets: Vec<TimelineBucket>,
    pub app_usage: Vec<AppUsageStat>,
    pub recent_events: Vec<MonitorEvent>,
}

impl DailyUsageRecord {
    pub fn new_for_date(now: DateTime<Local>, goal_minutes: u32) -> Self {
        let date = now.format("%Y-%m-%d").to_string();
        let ts = now.format("%H:%M:%S").to_string();
        // Pre-populate 7 half-hour timeline ticks matching 17:30 -> 20:30 default window
        // while also dynamically tracking any active window minutes.
        let mut timeline_buckets = Vec::with_capacity(7);
        let start_min: u16 = 17 * 60 + 30;
        for idx in 0..7 {
            let m = start_min + (idx * 30);
            timeline_buckets.push(TimelineBucket {
                label: format!("{:02}:{:02}", m / 60, m % 60),
                minute_of_day: m,
                focus_score: 0,
                active_seconds: 0,
                allowed_hits: 0,
                blocked_hits: 0,
            });
        }

        Self {
            session_id: format!("FV-{}", date),
            date,
            first_seen_at: ts.clone(),
            last_seen_at: ts,
            total_pc_active_secs: 0,
            study_window_completed_secs: 0,
            goal_minutes,
            blocked_app_events: 0,
            blocked_site_events: 0,
            allowed_site_requests: 0,
            timeline_buckets,
            app_usage: Vec::new(),
            recent_events: Vec::new(),
        }
    }

    pub fn push_event(&mut self, event: MonitorEvent) {
        self.recent_events.insert(0, event);
        if self.recent_events.len() > 60 {
            self.recent_events.truncate(60);
        }
    }

    pub fn record_tick(
        &mut self,
        now: DateTime<Local>,
        elapsed_secs: u64,
        in_study_window: bool,
        observed_processes: &[String],
    ) {
        self.last_seen_at = now.format("%H:%M:%S").to_string();
        self.total_pc_active_secs = self.total_pc_active_secs.saturating_add(elapsed_secs);
        if in_study_window {
            self.study_window_completed_secs =
                self.study_window_completed_secs.saturating_add(elapsed_secs);
        }

        let cur_min = (now.hour() * 60 + now.minute()) as u16;
        if let Some(bucket) = self
            .timeline_buckets
            .iter_mut()
            .min_by_key(|b| b.minute_of_day.abs_diff(cur_min))
        {
            if cur_min.abs_diff(bucket.minute_of_day) <= 30 {
                bucket.active_seconds = bucket.active_seconds.saturating_add(elapsed_secs as u32);
                let base_score = ((bucket.active_seconds.min(1800) as f32 / 1800.0) * 75.0) as u8;
                let bonus = (bucket.allowed_hits.min(25) as u8).saturating_mul(1);
                bucket.focus_score = (base_score + bonus).min(100);
            }
        }

        let time_str = self.last_seen_at.clone();
        for proc_name in observed_processes {
            let lower = proc_name.to_ascii_lowercase();
            if let Some(existing) = self.app_usage.iter_mut().find(|a| a.process_name == lower) {
                existing.active_secs = existing.active_secs.saturating_add(elapsed_secs);
                existing.last_seen = time_str.clone();
            } else if self.app_usage.len() < 120 {
                self.app_usage.push(AppUsageStat {
                    process_name: lower,
                    active_secs: elapsed_secs,
                    last_seen: time_str.clone(),
                    times_blocked: 0,
                });
            }
        }
        // Keep sorted by most used descending
        self.app_usage
            .sort_by(|a, b| b.active_secs.cmp(&a.active_secs));
    }

    pub fn record_blocked_app(&mut self, process_name: &str, now: DateTime<Local>, end_label: &str) {
        self.blocked_app_events = self.blocked_app_events.saturating_add(1);
        let lower = process_name.to_ascii_lowercase();
        let ts = now.format("%H:%M:%S").to_string();
        if let Some(existing) = self.app_usage.iter_mut().find(|a| a.process_name == lower) {
            existing.times_blocked = existing.times_blocked.saturating_add(1);
            existing.last_seen = ts.clone();
        } else {
            self.app_usage.push(AppUsageStat {
                process_name: lower.clone(),
                active_secs: 0,
                last_seen: ts.clone(),
                times_blocked: 1,
            });
        }
        self.push_event(MonitorEvent {
            timestamp: ts,
            target: lower,
            kind: MonitorEventKind::BlockedApp,
            rule_status: format!("Terminated until {}", end_label),
            state_badge: "BLOCKED".to_string(),
        });
    }
}
