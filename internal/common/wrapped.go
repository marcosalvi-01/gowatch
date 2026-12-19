package common

import "time"

func WrappedYear(now time.Time) int {
	switch now.Month() {
	case time.January:
		if now.Day() <= 15 {
			return now.Year() - 1
		}
	case time.December:
		if now.Day() >= 15 {
			return now.Year()
		}
	}

	return 0
}
