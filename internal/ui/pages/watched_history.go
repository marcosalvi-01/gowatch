package pages

import (
	"cmp"
	"fmt"
	"maps"
	"math"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/marcosalvi-01/gowatch/internal/models"
	"github.com/marcosalvi-01/gowatch/internal/ui/shadcn/calendar"
	"golang.org/x/text/language"
	"golang.org/x/text/language/display"
)

const (
	watchedRatingStep         = 0.5
	watchedPeriodParam        = "period"
	watchedSortParam          = "sort"
	watchedGroupParam         = "group"
	watchedUnratedLabel       = "Unrated"
	watchedHistoryAll         = personFilmographyTypeAll
	watchedPeriodMonth        = "month"
	watchedPeriodYear         = "year"
	watchedPeriodCustom       = "custom"
	watchedSortWatchNewest    = "watch_newest"
	watchedSortWatchOldest    = "watch_oldest"
	watchedSortRatingHigh     = "rating_high"
	watchedSortRatingLow      = "rating_low"
	watchedSortReleaseNewest  = "release_newest"
	watchedSortReleaseOldest  = "release_oldest"
	watchedSortTitleAsc       = "title_asc"
	watchedSortTitleDesc      = "title_desc"
	watchedSortRuntimeShort   = "runtime_short"
	watchedSortRuntimeLong    = "runtime_long"
	watchedSortTMDBHigh       = "tmdb_high"
	watchedSortTMDBLow        = "tmdb_low"
	watchedGroupWatchDay      = "watch_day"
	watchedGroupWatchMonth    = "watch_month"
	watchedGroupWatchYear     = "watch_year"
	watchedGroupReleaseYear   = "release_year"
	watchedGroupReleaseDecade = "release_decade"
	watchedGroupRating        = personFilmographySortRating
	watchedGroupNone          = "none"
	watchedRatingRated        = statsRankRated
	watchedRatingUnrated      = "unrated"
	watchedLocationTheater    = "theater"
	watchedLocationHome       = "home"
	watchedReleaseModeYear    = "year"
	watchedReleaseModeDecade  = "decade"
	watchedReleaseModeParam   = "release_mode"
	watchedReleaseFromParam   = "release_from"
	watchedReleaseToParam     = "release_to"
	watchedWatchTypeFirst     = "first"
	watchedWatchTypeRewatch   = "rewatch"
	watchedUnknownGroup       = "unknown"
)

type WatchedHistoryState struct {
	Period        string
	WatchFrom     string
	WatchTo       string
	Genres        []string
	Sort          string
	Group         string
	RatingStatus  string
	RatingMin     string
	RatingMax     string
	Theater       string
	ReleaseMode   string
	ReleaseYear   string
	ReleaseDecade string
	ReleaseFrom   string
	ReleaseTo     string
	Language      string
	WatchType     string
	MoreOpen      bool
	MoreSpecified bool
	Validation    string
}

type watchedHistoryOption struct {
	Key   string
	Label string
}

type watchedHistoryGroup struct {
	Label  string
	Rating *float64
	Movies []models.WatchedMovie
}

type watchedHistoryFilter struct {
	Name  string
	Label string
}

type WatchedHistoryPage struct {
	State     WatchedHistoryState
	Groups    []watchedHistoryGroup
	Active    []watchedHistoryFilter
	Genres    []watchedHistoryOption
	Years     []watchedHistoryOption
	Decades   []watchedHistoryOption
	Languages []watchedHistoryOption
	Total     int
	Count     int
}

// WatchedHistoryQuery applies filter actions before validation and removes
// transient parameters so browser history contains only filter state.
func WatchedHistoryQuery(values url.Values) url.Values {
	query := maps.Clone(values)
	if query.Get("apply_genres") == "1" {
		query.Del("genre")
		for _, genre := range query["genre_choice"] {
			query.Add("genre", genre)
		}
	}
	if query.Get("apply_range") == "1" {
		query.Set(watchedPeriodParam, watchedPeriodCustom)
		query.Set("watch_from", query.Get("range_from"))
		query.Set("watch_to", query.Get("range_to"))
	}
	if mode := query.Get("apply_release"); mode != "" {
		for _, name := range []string{watchedGroupReleaseYear, watchedGroupReleaseDecade, watchedReleaseFromParam, watchedReleaseToParam} {
			query.Del(name)
		}
		query.Set(watchedReleaseModeParam, mode)
		switch mode {
		case watchedReleaseModeYear:
			query.Set(watchedGroupReleaseYear, query.Get("release_year_choice"))
		case watchedReleaseModeDecade:
			query.Set(watchedGroupReleaseDecade, query.Get("release_decade_choice"))
		case watchedPeriodCustom:
			query.Set(watchedReleaseFromParam, query.Get("release_from_choice"))
			query.Set(watchedReleaseToParam, query.Get("release_to_choice"))
		}
	}
	reset := query.Get("reset")
	switch reset {
	case "filters":
		for name := range query {
			switch name {
			case watchedSortParam, watchedGroupParam, "more":
			default:
				query.Del(name)
			}
		}
	case watchedPeriodParam:
		query.Del(watchedPeriodParam)
		query.Del("watch_from")
		query.Del("watch_to")
	case watchedReleaseModeParam:
		for _, name := range []string{watchedReleaseModeParam, watchedGroupReleaseYear, watchedGroupReleaseDecade, watchedReleaseFromParam, watchedReleaseToParam} {
			query.Del(name)
		}
	case "genre", watchedSortParam, watchedGroupParam, "rating_status", "rating_min", "rating_max",
		watchedLocationTheater, "watch_type", "language":
		query.Del(reset)
	}
	for _, name := range []string{
		"reset", "apply_range", "range_from", "range_to", "apply_release", "apply_genres", "genre_choice",
		"release_year_choice", "release_decade_choice", "release_from_choice", "release_to_choice",
	} {
		query.Del(name)
	}
	return query
}

func ParseWatchedHistoryState(values url.Values) (WatchedHistoryState, string) {
	state := WatchedHistoryState{
		Period:        values.Get(watchedPeriodParam),
		WatchFrom:     values.Get("watch_from"),
		WatchTo:       values.Get("watch_to"),
		Genres:        values["genre"],
		Sort:          values.Get(watchedSortParam),
		Group:         values.Get(watchedGroupParam),
		RatingStatus:  values.Get("rating_status"),
		RatingMin:     values.Get("rating_min"),
		RatingMax:     values.Get("rating_max"),
		Theater:       values.Get(watchedLocationTheater),
		ReleaseMode:   values.Get(watchedReleaseModeParam),
		ReleaseYear:   values.Get(watchedGroupReleaseYear),
		ReleaseDecade: values.Get(watchedGroupReleaseDecade),
		ReleaseFrom:   values.Get(watchedReleaseFromParam),
		ReleaseTo:     values.Get(watchedReleaseToParam),
		Language:      values.Get("language"),
		WatchType:     values.Get("watch_type"),
		MoreOpen:      values.Get("more") == "1",
		MoreSpecified: values.Has("more"),
	}
	state = normalizeWatchedHistoryState(state)
	for _, genre := range state.Genres {
		id, err := strconv.ParseInt(genre, 10, 64)
		if err != nil || id < 1 {
			return state, "Choose a valid genre."
		}
	}
	return state, validateWatchedHistoryState(state)
}

func normalizeWatchedHistoryState(state WatchedHistoryState) WatchedHistoryState {
	if state.Period != watchedPeriodMonth && state.Period != watchedPeriodYear && state.Period != watchedPeriodCustom {
		state.Period = watchedHistoryAll
	}
	if !slices.Contains([]string{
		watchedSortWatchNewest, watchedSortWatchOldest, watchedSortRatingHigh, watchedSortRatingLow,
		watchedSortReleaseNewest, watchedSortReleaseOldest, watchedSortTitleAsc, watchedSortTitleDesc,
		watchedSortRuntimeShort, watchedSortRuntimeLong, watchedSortTMDBHigh, watchedSortTMDBLow,
	}, state.Sort) {
		state.Sort = watchedSortWatchNewest
	}
	if !slices.Contains([]string{
		watchedGroupWatchDay, watchedGroupWatchMonth, watchedGroupWatchYear, watchedGroupReleaseYear,
		watchedGroupReleaseDecade, watchedGroupRating, watchedGroupNone,
	}, state.Group) {
		state.Group = watchedGroupWatchDay
	}
	if state.RatingStatus != watchedRatingRated && state.RatingStatus != watchedRatingUnrated {
		state.RatingStatus = watchedHistoryAll
	}
	if state.Theater != watchedLocationTheater && state.Theater != watchedLocationHome {
		state.Theater = watchedHistoryAll
	}
	if !slices.Contains([]string{watchedReleaseModeYear, watchedReleaseModeDecade, watchedPeriodCustom}, state.ReleaseMode) {
		state.ReleaseMode = watchedHistoryAll
	}
	if state.WatchType != watchedWatchTypeFirst && state.WatchType != watchedWatchTypeRewatch {
		state.WatchType = watchedHistoryAll
	}
	return state
}

func validateWatchedHistoryState(state WatchedHistoryState) string {
	if message := validateWatchedDateRange(state); message != "" {
		return message
	}
	if message := validateWatchedRatingRange(state); message != "" {
		return message
	}
	return validateWatchedReleaseRange(state)
}

func validateWatchedDateRange(state WatchedHistoryState) string {
	if state.Period != watchedPeriodCustom {
		return ""
	}
	from, fromErr := parseOptionalDate(state.WatchFrom)
	to, toErr := parseOptionalDate(state.WatchTo)
	if fromErr != nil || toErr != nil || (from == nil && to == nil) {
		return "Enter valid watch dates."
	}
	if from != nil && to != nil && from.After(*to) {
		return "Start date must not be after end date."
	}
	return ""
}

func validateWatchedRatingRange(state WatchedHistoryState) string {
	minimum, minErr := parseOptionalFloat(state.RatingMin)
	maximum, maxErr := parseOptionalFloat(state.RatingMax)
	if minErr != nil || maxErr != nil || invalidRatingBound(minimum) || invalidRatingBound(maximum) {
		return "Rating must be between 0 and 5."
	}
	if minimum != nil && maximum != nil && *minimum > *maximum {
		return "Minimum rating must not exceed maximum rating."
	}
	return ""
}

func invalidRatingBound(value *float64) bool {
	return value != nil && (math.IsNaN(*value) || *value < 0 || *value > 5)
}

func validateWatchedReleaseRange(state WatchedHistoryState) string {
	if state.ReleaseMode == watchedPeriodCustom {
		from, fromErr := parseOptionalYear(state.ReleaseFrom)
		to, toErr := parseOptionalYear(state.ReleaseTo)
		if fromErr != nil || toErr != nil || (from == nil && to == nil) {
			return "Enter valid release years."
		}
		if from != nil && to != nil && *from > *to {
			return "Start year must not exceed end year."
		}
	}
	if state.ReleaseMode == watchedReleaseModeYear {
		if year, err := parseOptionalYear(state.ReleaseYear); err != nil || year == nil {
			return "Choose a valid release year."
		}
	}
	if state.ReleaseMode == watchedReleaseModeDecade {
		decade, err := parseOptionalYear(state.ReleaseDecade)
		if err != nil || decade == nil || *decade%10 != 0 {
			return "Choose a valid release decade."
		}
	}
	return ""
}

func PrepareWatchedHistory(movies []models.WatchedMovie, state WatchedHistoryState, now time.Time) WatchedHistoryPage {
	state = normalizeWatchedHistoryState(state)
	page := WatchedHistoryPage{State: state, Total: len(movies)}
	page.Genres, page.Years, page.Decades, page.Languages = watchedHistoryOptions(movies)
	page.Active = watchedHistoryActiveFilters(state, page.Genres, page.Languages)
	filtered := make([]models.WatchedMovie, 0, len(movies))
	for _, movie := range movies {
		if matchesWatchedHistory(movie, state, now) {
			filtered = append(filtered, movie)
		}
	}
	page.Count = len(filtered)
	page.Groups = groupWatchedHistory(filtered, state)
	return page
}

func watchedHistoryActiveFilters(state WatchedHistoryState, genres, languages []watchedHistoryOption) []watchedHistoryFilter {
	var active []watchedHistoryFilter
	if state.Period != watchedHistoryAll {
		_, label := watchedHistoryDateRange(state)
		active = append(active, watchedHistoryFilter{Name: watchedPeriodParam, Label: label})
	}
	if len(state.Genres) > 0 {
		labels := make([]string, 0, len(state.Genres))
		for _, genre := range state.Genres {
			labels = append(labels, optionLabel(genres, genre))
		}
		active = append(active, watchedHistoryFilter{Name: "genre", Label: strings.Join(labels, ", ")})
	}
	if state.RatingStatus != watchedHistoryAll {
		label := watchedUnratedLabel
		if state.RatingStatus == watchedRatingRated {
			label = "Rated"
		}
		active = append(active, watchedHistoryFilter{Name: "rating_status", Label: label})
	}
	if state.RatingMin != "" {
		active = append(active, watchedHistoryFilter{Name: "rating_min", Label: "Rating ≥ " + state.RatingMin})
	}
	if state.RatingMax != "" {
		active = append(active, watchedHistoryFilter{Name: "rating_max", Label: "Rating ≤ " + state.RatingMax})
	}
	switch state.Theater {
	case watchedLocationTheater:
		active = append(active, watchedHistoryFilter{Name: watchedLocationTheater, Label: "In theaters"})
	case watchedLocationHome:
		active = append(active, watchedHistoryFilter{Name: watchedLocationTheater, Label: "Not in theaters"})
	}
	if state.ReleaseMode != watchedHistoryAll {
		active = append(active, watchedHistoryFilter{Name: watchedReleaseModeParam, Label: "Released: " + watchedReleaseLabel(state)})
	}
	if state.Language != "" {
		active = append(active, watchedHistoryFilter{Name: "language", Label: optionLabel(languages, state.Language)})
	}
	if state.WatchType != watchedHistoryAll {
		label := "Rewatches"
		if state.WatchType == watchedWatchTypeFirst {
			label = "First watches"
		}
		active = append(active, watchedHistoryFilter{Name: "watch_type", Label: label})
	}
	return active
}

func optionLabel(options []watchedHistoryOption, key string) string {
	for _, option := range options {
		if option.Key == key {
			return option.Label
		}
	}
	return key
}

func rangeLabel(from, to string) string {
	if from == "" {
		return "through " + to
	}
	if to == "" {
		return "from " + from
	}
	return from + "–" + to
}

func watchedReleaseLabel(state WatchedHistoryState) string {
	switch state.ReleaseMode {
	case watchedReleaseModeYear:
		if state.ReleaseYear != "" {
			return state.ReleaseYear
		}
	case watchedReleaseModeDecade:
		if state.ReleaseDecade != "" {
			return state.ReleaseDecade + "s"
		}
	case watchedPeriodCustom:
		if state.ReleaseFrom != "" || state.ReleaseTo != "" {
			return rangeLabel(state.ReleaseFrom, state.ReleaseTo)
		}
	}
	return "Any release"
}

func watchedHistoryDateRange(state WatchedHistoryState) (calendar.DateRange, string) {
	var selected calendar.DateRange
	if date, err := time.ParseInLocation(time.DateOnly, state.WatchFrom, time.Local); err == nil {
		selected.From = date
	}
	if date, err := time.ParseInLocation(time.DateOnly, state.WatchTo, time.Local); err == nil {
		selected.To = date
	}
	switch state.Period {
	case watchedPeriodYear:
		return selected, "This year"
	case watchedPeriodMonth:
		return selected, "This month"
	case watchedPeriodCustom:
		from, to := "", ""
		if !selected.From.IsZero() {
			from = selected.From.Format("Jan 2, 2006")
		}
		if !selected.To.IsZero() {
			to = selected.To.Format("Jan 2, 2006")
		}
		if from == "" && to == "" {
			return selected, "Custom dates"
		}
		return selected, rangeLabel(from, to)
	default:
		return selected, "All time"
	}
}

func watchedHistoryMoreValue(state WatchedHistoryState) string {
	if watchedHistoryAdvancedOpen(state) {
		return "1"
	}
	return "0"
}

func watchedHistoryAdvancedOpen(state WatchedHistoryState) bool {
	if state.MoreSpecified {
		return state.MoreOpen
	}
	return state.RatingStatus != watchedHistoryAll || state.RatingMin != "" || state.RatingMax != "" ||
		state.Theater != watchedHistoryAll || state.WatchType != watchedHistoryAll ||
		state.ReleaseMode != watchedHistoryAll || state.Language != ""
}

func matchesWatchedHistory(movie models.WatchedMovie, state WatchedHistoryState, now time.Time) bool {
	return matchesWatchedDate(movie, state, now) &&
		matchesWatchedGenre(movie, state.Genres) &&
		matchesWatchedRating(movie, state) &&
		matchesWatchedTheater(movie, state.Theater) &&
		matchesWatchedRelease(movie, state) &&
		(state.Language == "" || movie.MovieDetails.Movie.OriginalLanguage == state.Language) &&
		matchesWatchedType(movie, state.WatchType)
}

func matchesWatchedDate(movie models.WatchedMovie, state WatchedHistoryState, now time.Time) bool {
	date := movie.Date
	switch state.Period {
	case watchedPeriodMonth:
		year, month, _ := now.In(time.Local).Date()
		if date.Year() != year || date.Month() != month {
			return false
		}
	case watchedPeriodYear:
		if date.Year() != now.In(time.Local).Year() {
			return false
		}
	case watchedPeriodCustom:
		day := date.Format("2006-01-02")
		if state.WatchFrom != "" && day < state.WatchFrom || state.WatchTo != "" && day > state.WatchTo {
			return false
		}
	}
	return true
}

func matchesWatchedGenre(movie models.WatchedMovie, genreIDs []string) bool {
	for _, genreID := range genreIDs {
		found := false
		for _, genre := range movie.MovieDetails.Genres {
			if strconv.FormatInt(genre.ID, 10) == genreID {
				found = true
				break
			}
		}
		if !found {
			return false
		}
	}
	return true
}

func matchesWatchedRating(movie models.WatchedMovie, state WatchedHistoryState) bool {
	if state.RatingStatus == watchedRatingRated && movie.Rating == nil ||
		state.RatingStatus == watchedRatingUnrated && movie.Rating != nil {
		return false
	}
	if movie.Rating == nil {
		return state.RatingMin == "" && state.RatingMax == ""
	}
	if state.RatingMin != "" {
		minimum, _ := strconv.ParseFloat(state.RatingMin, 64)
		if *movie.Rating < minimum {
			return false
		}
	}
	if state.RatingMax != "" {
		maximum, _ := strconv.ParseFloat(state.RatingMax, 64)
		if *movie.Rating > maximum {
			return false
		}
	}
	return true
}

func matchesWatchedTheater(movie models.WatchedMovie, theater string) bool {
	return theater == watchedHistoryAll ||
		theater == watchedLocationTheater && movie.InTheaters ||
		theater == watchedLocationHome && !movie.InTheaters
}

func matchesWatchedRelease(movie models.WatchedMovie, state WatchedHistoryState) bool {
	release := movie.MovieDetails.Movie.ReleaseDate
	switch state.ReleaseMode {
	case watchedReleaseModeYear:
		return state.ReleaseYear == "" || release != nil && strconv.Itoa(release.Year()) == state.ReleaseYear
	case watchedReleaseModeDecade:
		return state.ReleaseDecade == "" || release != nil && strconv.Itoa(release.Year()/10*10) == state.ReleaseDecade
	case watchedPeriodCustom:
		if release == nil {
			return false
		}
		year := release.Year()
		if state.ReleaseFrom != "" {
			minimum, _ := strconv.Atoi(state.ReleaseFrom)
			if year < minimum {
				return false
			}
		}
		if state.ReleaseTo != "" {
			maximum, _ := strconv.Atoi(state.ReleaseTo)
			if year > maximum {
				return false
			}
		}
	}
	return true
}

func matchesWatchedType(movie models.WatchedMovie, watchType string) bool {
	return watchType == watchedHistoryAll ||
		watchType == watchedWatchTypeFirst && !movie.IsRewatch ||
		watchType == watchedWatchTypeRewatch && movie.IsRewatch
}

func groupWatchedHistory(movies []models.WatchedMovie, state WatchedHistoryState) []watchedHistoryGroup {
	if state.Group == watchedGroupNone {
		return []watchedHistoryGroup{{Movies: sortWatchedHistory(movies, state.Sort)}}
	}
	groups := make(map[string][]models.WatchedMovie)
	labels := make(map[string]string)
	for _, movie := range movies {
		key, label := watchedHistoryGroupKey(movie, state.Group)
		labels[key] = label
		groups[key] = append(groups[key], movie)
	}
	keys := slices.SortedFunc(maps.Keys(groups), func(a, b string) int {
		return compareWatchedGroupKeys(a, b, state.Group, state.Sort)
	})
	result := make([]watchedHistoryGroup, 0, len(keys))
	for _, key := range keys {
		group := watchedHistoryGroup{
			Label:  labels[key],
			Movies: sortWatchedHistory(groups[key], state.Sort),
		}
		if state.Group == watchedGroupRating && key != watchedRatingUnrated {
			value := float64(mustAtoi(key)) * watchedRatingStep
			group.Rating = &value
		}
		result = append(result, group)
	}
	return result
}

func watchedHistoryGroupKey(movie models.WatchedMovie, group string) (string, string) {
	date := movie.Date
	switch group {
	case watchedGroupWatchDay:
		return date.Format("2006-01-02"), date.Format("Mon 02 Jan 2006")
	case watchedGroupWatchMonth:
		return date.Format("2006-01"), date.Format("January 2006")
	case watchedGroupWatchYear:
		return strconv.Itoa(date.Year()), strconv.Itoa(date.Year())
	case watchedGroupReleaseYear, watchedGroupReleaseDecade:
		release := movie.MovieDetails.Movie.ReleaseDate
		if release == nil {
			return watchedUnknownGroup, "Unknown release date"
		}
		if group == watchedGroupReleaseYear {
			return strconv.Itoa(release.Year()), strconv.Itoa(release.Year())
		}
		decade := release.Year() / 10 * 10
		return strconv.Itoa(decade), fmt.Sprintf("%ds", decade)
	case watchedGroupRating:
		if movie.Rating == nil {
			return watchedRatingUnrated, watchedUnratedLabel
		}
		bucket := int(math.Round(*movie.Rating / watchedRatingStep))
		return strconv.Itoa(bucket), fmt.Sprintf("%.1f out of 5 stars", float64(bucket)*watchedRatingStep)
	}
	return "", ""
}

func compareWatchedGroupKeys(a, b, group, sortBy string) int {
	if group == watchedGroupRating {
		if a == watchedRatingUnrated {
			return 1
		}
		if b == watchedRatingUnrated {
			return -1
		}
		return cmp.Compare(mustAtoi(b), mustAtoi(a))
	}
	if a == watchedUnknownGroup {
		return 1
	}
	if b == watchedUnknownGroup {
		return -1
	}
	order := cmp.Compare(a, b)
	if group == watchedGroupWatchYear || group == watchedGroupReleaseYear || group == watchedGroupReleaseDecade {
		order = cmp.Compare(mustAtoi(a), mustAtoi(b))
	}
	ascending := sortBy == watchedSortWatchOldest && strings.HasPrefix(group, "watch_") ||
		sortBy == watchedSortReleaseOldest && strings.HasPrefix(group, "release_")
	if ascending {
		return order
	}
	return -order
}

func sortWatchedHistory(movies []models.WatchedMovie, sortBy string) []models.WatchedMovie {
	sorted := slices.Clone(movies)
	slices.SortStableFunc(sorted, func(a, b models.WatchedMovie) int {
		return cmp.Or(
			compareWatchedMovies(a, b, sortBy),
			b.Date.Compare(a.Date),
			cmp.Compare(a.ID, b.ID),
		)
	})
	return sorted
}

func compareWatchedMovies(a, b models.WatchedMovie, sortBy string) int {
	switch sortBy {
	case watchedSortWatchOldest:
		return a.Date.Compare(b.Date)
	case watchedSortRatingHigh, watchedSortRatingLow:
		return compareOptionalFloat(a.Rating, b.Rating, sortBy == watchedSortRatingHigh)
	case watchedSortReleaseNewest, watchedSortReleaseOldest:
		return compareOptionalDate(a.MovieDetails.Movie.ReleaseDate, b.MovieDetails.Movie.ReleaseDate, sortBy == watchedSortReleaseNewest)
	case watchedSortTitleAsc, watchedSortTitleDesc:
		order := strings.Compare(strings.ToLower(a.MovieDetails.Movie.Title), strings.ToLower(b.MovieDetails.Movie.Title))
		if sortBy == watchedSortTitleDesc {
			return -order
		}
		return order
	case watchedSortRuntimeShort, watchedSortRuntimeLong:
		return compareOptionalRuntime(a.MovieDetails.Runtime, b.MovieDetails.Runtime, sortBy == watchedSortRuntimeLong)
	case watchedSortTMDBHigh, watchedSortTMDBLow:
		aRated := a.MovieDetails.Movie.VoteCount > 0
		bRated := b.MovieDetails.Movie.VoteCount > 0
		if aRated != bRated {
			if aRated {
				return -1
			}
			return 1
		}
		if !aRated {
			return 0
		}
		order := cmp.Compare(a.MovieDetails.Movie.VoteAverage, b.MovieDetails.Movie.VoteAverage)
		if sortBy == watchedSortTMDBHigh {
			return -order
		}
		return order
	default:
		return b.Date.Compare(a.Date)
	}
}

func compareOptionalRuntime(a, b int, descending bool) int {
	aKnown, bKnown := a > 0, b > 0
	if aKnown != bKnown {
		if aKnown {
			return -1
		}
		return 1
	}
	if !aKnown {
		return 0
	}
	order := cmp.Compare(a, b)
	if descending {
		return -order
	}
	return order
}

func compareOptionalFloat(a, b *float64, descending bool) int {
	if a == nil && b == nil {
		return 0
	}
	if a == nil {
		return 1
	}
	if b == nil {
		return -1
	}
	order := cmp.Compare(*a, *b)
	if descending {
		return -order
	}
	return order
}

func compareOptionalDate(a, b *time.Time, descending bool) int {
	if a == nil && b == nil {
		return 0
	}
	if a == nil {
		return 1
	}
	if b == nil {
		return -1
	}
	order := a.Compare(*b)
	if descending {
		return -order
	}
	return order
}

func watchedHistoryOptions(movies []models.WatchedMovie) ([]watchedHistoryOption, []watchedHistoryOption, []watchedHistoryOption, []watchedHistoryOption) {
	genres := make(map[int64]string)
	years, decades, languages := make(map[int]struct{}), make(map[int]struct{}), make(map[string]struct{})
	for _, movie := range movies {
		for _, genre := range movie.MovieDetails.Genres {
			genres[genre.ID] = genre.Name
		}
		if release := movie.MovieDetails.Movie.ReleaseDate; release != nil {
			years[release.Year()] = struct{}{}
			decades[release.Year()/10*10] = struct{}{}
		}
		if language := movie.MovieDetails.Movie.OriginalLanguage; language != "" {
			languages[language] = struct{}{}
		}
	}
	genreOptions := make([]watchedHistoryOption, 0, len(genres))
	for id, name := range genres {
		genreOptions = append(genreOptions, watchedHistoryOption{Key: strconv.FormatInt(id, 10), Label: name})
	}
	slices.SortFunc(genreOptions, func(a, b watchedHistoryOption) int { return strings.Compare(a.Label, b.Label) })
	yearOptions := numericOptions(years)
	decadeOptions := numericOptions(decades)
	for i := range decadeOptions {
		decadeOptions[i].Label += "s"
	}
	languageOptions := make([]watchedHistoryOption, 0, len(languages))
	for code := range languages {
		label := code
		if tag, err := language.Parse(code); err == nil && tag != language.Und {
			label = display.English.Languages().Name(tag)
		}
		languageOptions = append(languageOptions, watchedHistoryOption{Key: code, Label: label})
	}
	slices.SortFunc(languageOptions, func(a, b watchedHistoryOption) int { return strings.Compare(a.Label, b.Label) })
	return genreOptions, yearOptions, decadeOptions, languageOptions
}

func numericOptions(values map[int]struct{}) []watchedHistoryOption {
	keys := slices.Sorted(maps.Keys(values))
	options := make([]watchedHistoryOption, 0, len(keys))
	for _, key := range keys {
		options = append(options, watchedHistoryOption{Key: strconv.Itoa(key), Label: strconv.Itoa(key)})
	}
	return options
}

func parseOptionalDate(value string) (*time.Time, error) {
	if value == "" {
		return nil, nil
	}
	date, err := time.ParseInLocation("2006-01-02", value, time.Local)
	if err != nil {
		return nil, err
	}
	return &date, nil
}

func parseOptionalFloat(value string) (*float64, error) {
	if value == "" {
		return nil, nil
	}
	number, err := strconv.ParseFloat(value, 64)
	if err != nil {
		return nil, err
	}
	return &number, nil
}

func parseOptionalYear(value string) (*int, error) {
	if value == "" {
		return nil, nil
	}
	year, err := strconv.Atoi(value)
	if err != nil || year < 1 || year > 9999 {
		return nil, fmt.Errorf("invalid year")
	}
	return &year, nil
}

func mustAtoi(value string) int {
	number, _ := strconv.Atoi(value)
	return number
}
