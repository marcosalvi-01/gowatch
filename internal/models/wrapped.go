package models

import "time"

type WrappedStats struct {
	Year               int
	ThroughDate        time.Time
	Watches            []WrappedWatch
	TotalWatches       int64
	UniqueMovies       int64
	TotalHours         float64
	MonthlyWatches     []PeriodCount
	PeakMonth          PeriodCount
	PeakDay            *MostWatchedDay
	LongestStreak      StreakStats
	TheaterWatches     int64
	HomeWatches        int64
	Genres             []GenreCount
	LanguageCount      int
	TopLanguages       []LanguageCount
	TopReleaseDecade   int
	OldestReleaseMovie *WrappedWatch
	NewestReleaseMovie *WrappedWatch
	Actors             []TopActor
	Directors          []TopCrewMember
	FavoriteActor      *RatedPerson
	FavoriteDirector   *RatedPerson
	RewatchCount       int64
	MostRewatchedMovie *TopMovie
	HighestRated       []RatedMovie
	MostAboveTMDB      *MovieRatingComparison
	MostBelowTMDB      *MovieRatingComparison
}

func (s *WrappedStats) HasRelevantActor() bool {
	return len(s.Actors) > 0 && s.Actors[0].WatchCount >= 2
}

func (s *WrappedStats) HasRelevantDirector() bool {
	return len(s.Directors) > 0 && s.Directors[0].WatchCount >= 2
}

type WrappedWatch struct {
	MovieID          int64
	Title            string
	PosterPath       string
	WatchedDate      time.Time
	RuntimeMinutes   int64
	ReleaseDate      *time.Time
	OriginalLanguage string
	TMDBRating       float64
	TMDBVoteCount    int64
	Rating           *float64
	InTheaters       bool
	PreviouslySeen   bool
	Genres           []Genre
	ActorIDs         []int64
	DirectorIDs      []int64
}

type WrappedMoviePerson struct {
	MovieID  int64
	PersonID int64
	Role     string
}
