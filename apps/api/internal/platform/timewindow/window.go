package timewindow

import (
	"fmt"
	"time"
)

// Window defines an authoritative daily operating window in the user's local timezone.
type Window struct {
	StartHour   int
	StartMinute int
	EndHour     int
	EndMinute   int
	AllowedDays []time.Weekday // Empty means all 7 days
}

var (
	DailyOrbitWindow         = Window{StartHour: 6, EndHour: 22}
	SuperNovaWindow          = Window{StartHour: 6, EndHour: 22, AllowedDays: []time.Weekday{time.Monday, time.Tuesday, time.Wednesday, time.Thursday, time.Friday, time.Saturday}}
	SundayMeteorWindow       = Window{StartHour: 6, EndHour: 22, AllowedDays: []time.Weekday{time.Sunday}}
	BrainGalaxySchoolWindow  = Window{StartHour: 8, EndHour: 18}
	BrainGalaxyDefaultWindow = Window{StartHour: 8, EndHour: 20}
)

// BrainGalaxyHours are the minutes after local midnight in which Brain Galaxy is
// open for one student. The parent's hours can only narrow the base hours.
type BrainGalaxyHours struct {
	StartMinutes int
	EndMinutes   int
	// LimitedBySchool is true when the school hours cut off part of the hours
	// the parent chose.
	LimitedBySchool bool
}

// IsEmpty reports whether no opening time is left.
func (h BrainGalaxyHours) IsEmpty() bool { return h.StartMinutes >= h.EndMinutes }

// Window returns the hours as a daily window. Do not call it when IsEmpty.
func (h BrainGalaxyHours) Window() Window {
	return Window{
		StartHour: h.StartMinutes / 60, StartMinute: h.StartMinutes % 60,
		EndHour: h.EndMinutes / 60, EndMinute: h.EndMinutes % 60,
	}
}

// EffectiveBrainGalaxyHours combines the base hours with the hours the parent
// chose. The game and the profile page both use it, so they always agree.
func EffectiveBrainGalaxyHours(school, hasParentHours bool, parentStart, parentEnd int) BrainGalaxyHours {
	base := BrainGalaxyDefaultWindow
	if school {
		base = BrainGalaxySchoolWindow
	}
	h := BrainGalaxyHours{
		StartMinutes: base.StartHour*60 + base.StartMinute,
		EndMinutes:   base.EndHour*60 + base.EndMinute,
	}
	if !hasParentHours {
		return h
	}
	h.LimitedBySchool = school && (parentStart < h.StartMinutes || parentEnd > h.EndMinutes)
	h.StartMinutes = max(h.StartMinutes, parentStart)
	h.EndMinutes = min(h.EndMinutes, parentEnd)
	return h
}

// Evaluation describes whether a feature is currently open for a user.
type Evaluation struct {
	IsOpen    bool      `json:"isOpen"`
	LocalDate string    `json:"localDate"`
	LocalTime time.Time `json:"localTime"`
	Reason    string    `json:"reason,omitempty"`
}

// LoadLocationSafe resolves an IANA timezone name with Asia/Jakarta fallback.
func LoadLocationSafe(tz string) *time.Location {
	if tz == "" {
		tz = "Asia/Jakarta"
	}
	loc, err := time.LoadLocation(tz)
	if err != nil {
		loc, err = time.LoadLocation("Asia/Jakarta")
		if err != nil {
			loc = time.FixedZone("WIB", 7*3600)
		}
	}
	return loc
}

// LocalDateString returns YYYY-MM-DD in the student's configured timezone.
func LocalDateString(now time.Time, tz string) string {
	return now.In(LoadLocationSafe(tz)).Format("2006-01-02")
}

// ISOWeekKey returns the ISO 8601 week key ("YYYY-Www") in the given IANA
// timezone (falling back to Asia/Jakarta like LoadLocationSafe), rolling over
// at local Monday 00:00.
func ISOWeekKey(now time.Time, tz string) string {
	yr, wk := now.In(LoadLocationSafe(tz)).ISOWeek()
	return fmt.Sprintf("%04d-W%02d", yr, wk)
}

// Evaluate checks if the given instant falls within the operating window in tz.
func Evaluate(now time.Time, tz string, w Window) Evaluation {
	local := now.In(LoadLocationSafe(tz))
	eval := Evaluation{
		LocalDate: local.Format("2006-01-02"),
		LocalTime: local,
	}

	if len(w.AllowedDays) > 0 {
		dayOK := false
		for _, d := range w.AllowedDays {
			if local.Weekday() == d {
				dayOK = true
				break
			}
		}
		if !dayOK {
			eval.IsOpen = false
			eval.Reason = fmt.Sprintf("closed on %s", local.Weekday().String())
			return eval
		}
	}

	minutesNow := local.Hour()*60 + local.Minute()
	startMinutes := w.StartHour*60 + w.StartMinute
	endMinutes := w.EndHour*60 + w.EndMinute

	if minutesNow >= startMinutes && minutesNow < endMinutes {
		eval.IsOpen = true
		return eval
	}

	eval.IsOpen = false
	eval.Reason = fmt.Sprintf("open %02d:%02d-%02d:%02d local time", w.StartHour, w.StartMinute, w.EndHour, w.EndMinute)
	return eval
}

// NextOpenTime returns the next local start time when w is open.
// If w is already open at now, it returns now in the configured timezone.
func NextOpenTime(now time.Time, tz string, w Window) time.Time {
	loc := LoadLocationSafe(tz)
	local := now.In(loc)
	if Evaluate(now, tz, w).IsOpen {
		return local
	}
	dayAllowed := func(wd time.Weekday) bool {
		if len(w.AllowedDays) == 0 {
			return true
		}
		for _, d := range w.AllowedDays {
			if d == wd {
				return true
			}
		}
		return false
	}
	startMinutes := w.StartHour*60 + w.StartMinute
	for offset := 0; offset <= 7; offset++ {
		day := time.Date(local.Year(), local.Month(), local.Day()+offset, w.StartHour, w.StartMinute, 0, 0, loc)
		if !dayAllowed(day.Weekday()) {
			continue
		}
		if offset == 0 && local.Hour()*60+local.Minute() >= startMinutes {
			continue
		}
		return day
	}
	return local
}
