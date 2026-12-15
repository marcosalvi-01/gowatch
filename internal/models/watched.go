package models

import "time"

// TrendDirection represents the direction of a trend
type TrendDirection string

const (
	TrendUp      TrendDirection = "up"
	TrendDown    TrendDirection = "down"
	TrendNeutral TrendDirection = "neutral"
)

// WatchedMovie is a movie and some more info relative for the specific watch
type WatchedMovie struct {
	ID           int64
	MovieDetails MovieDetails
	Date         time.Time
	InTheaters   bool
	Rating       *float64
	IsRewatch    bool
}

// WatchedMoviesInDay represents a day and all the movies watched in that day.
// Used in the watched page to group movies by watched day
type WatchedMoviesInDay struct {
	Date   time.Time
	Movies []WatchedMovieInDay
}

type WatchedMovieInDay struct {
	MovieDetails MovieDetails
	InTheaters   bool
	Rating       *float64
}

type WatchedMovieRecord struct {
	ID         int64
	Date       time.Time
	InTheaters bool
	Rating     *float64
}

type WatchedMovieRecords struct {
	MovieDetails MovieDetails
	Records      []WatchedMovieRecord
}

type PersonWatchRoleKind string

const (
	PersonWatchRoleKindActing PersonWatchRoleKind = "acting"
	PersonWatchRoleKindCrew   PersonWatchRoleKind = "crew"
)

type PersonWatchRole struct {
	Kind  PersonWatchRoleKind
	Label string
}

type PersonWatchMovieMatch struct {
	ID              int64
	Title           string
	PosterPath      string
	WatchCount      int64
	LastWatchedDate time.Time
	Role            PersonWatchRole
}

type PersonWatchActivity struct {
	TotalWatchCount  int64
	ActingMovieCount int
	CrewMovieCount   int
	ActorRank        *int64
	Ranks            []PersonWatchRank
	Movies           []PersonWatchedMovie
}

type PersonWatchRank struct {
	Role                    string
	Label                   string
	MostWatchedRank         *int64
	MostWatchedLabel        string
	FavoriteRank            *int64
	FavoriteAverageRating   float64
	FavoriteRatedMovieCount int64
}

type RatedPersonRank struct {
	RoleKey         string
	ID              int64
	AverageRating   float64
	RatedMovieCount int64
}

type PersonWatchedMovie struct {
	ID              int64
	Title           string
	PosterPath      string
	WatchCount      int64
	LastWatchedDate time.Time
	Roles           []PersonWatchRole
}

// WatchedStats contains all statistics for watched movies
type WatchedStats struct {
	TotalWatched                int64
	RewatchStats                RewatchStats
	LongestStreak               StreakStats
	Ratings                     RatingStats
	TheaterVsHome               []TheaterCount
	MonthlyLastYear             []PeriodCount
	MonthlyTheaterLastYear      []PeriodCount
	Studios                     []StudioStats
	Watchlist                   WatchlistStats
	YearlyAllTime               []PeriodStats
	DailyWatchCountsLastYear    []DailyWatchCount
	WeekdayDistribution         []PeriodCount
	Genres                      []GenreCount
	ReleaseYearDistribution     []ReleaseYearCount
	MostWatchedMovies           []TopMovie
	MostWatchedDay              *MostWatchedDay
	MostWatchedActors           []TopActor
	TopDirectors                []TopCrewMember
	TopWriters                  []TopCrewMember
	TopComposers                []TopCrewMember
	TopCinematographers         []TopCrewMember
	TopLanguages                []LanguageCount
	LongestMovieWatched         *RuntimeMovie
	ShortestMovieWatched        *RuntimeMovie
	BudgetTierDistribution      []BudgetTierCount
	TopReturnOnInvestmentMovies []MovieFinancial
	BiggestBudgetMovies         []MovieFinancial
	AvgPerDay                   float64
	AvgPerWeek                  float64
	AvgPerMonth                 float64
	TotalHoursWatched           float64
	AvgHoursPerDay              float64
	AvgHoursPerWeek             float64
	AvgHoursPerMonth            float64
	MonthlyHoursLastYear        []PeriodHours
	MonthlyHoursTrendDirection  TrendDirection
	MonthlyHoursTrendValue      float64
	MonthlyMoviesTrendDirection TrendDirection
	MonthlyMoviesTrendValue     int64
	MonthlyGenreBreakdown       []MonthlyGenreBreakdown
}

type RatingStats struct {
	Summary                  RatingSummary
	Distribution             []RatingBucketCount
	MonthlyAverage           []PeriodRating
	TheaterVsHome            []TheaterRating
	HighestRatedMovies       []RatedMovie
	MovieComparisons         []MovieRatingComparison
	VsTMDB                   RatingVsTMDB
	ReleaseDecades           []DecadeRating
	FavoriteDirectors        []RatedPerson
	FavoriteActors           []RatedPerson
	FavoriteWriters          []RatedPerson
	FavoriteComposers        []RatedPerson
	FavoriteCinematographers []RatedPerson
	RewatchDrift             []RewatchRatingDrift
}

type RatingSummary struct {
	AverageRating float64
	RatedCount    int64
	UnratedCount  int64
	Coverage      float64
}

type RatingBucketCount struct {
	Rating float64
	Count  int64
}

type PeriodRating struct {
	Period        string
	AverageRating float64
	RatedCount    int64
}

type TheaterRating struct {
	InTheater     bool
	AverageRating float64
	RatedCount    int64
}

type RatedMovie struct {
	ID              int64
	Title           string
	PosterPath      string
	AverageRating   float64
	RatedWatchCount int64
	WatchCount      int64
}

type RatingVsTMDB struct {
	AverageUserRating  float64
	AverageTMDBRating  float64
	AverageDifference  float64
	ComparedMovieCount int64
}

type MovieRatingComparison struct {
	ID              int64
	Title           string
	PosterPath      string
	AverageRating   float64
	TMDBScore       *float64
	IMDbScore       *float64
	RTCriticsScore  *float64
	RTAudienceScore *float64
}

type DecadeRating struct {
	Decade          int
	AverageRating   float64
	RatedMovieCount int64
}

type RatedPerson struct {
	ID              int64
	Name            string
	ProfilePath     string
	Gender          int64
	AverageRating   float64
	RatedMovieCount int64
	WatchCount      int64
}

type RewatchRatingDrift struct {
	MovieID          int64
	Title            string
	PosterPath       string
	FirstRating      float64
	LastRating       float64
	RatingChange     float64
	RatedWatchCount  int64
	FirstWatchedDate time.Time
	LastWatchedDate  time.Time
}

type MonthlyGenreBreakdown struct {
	Month  string
	Genres map[string]int
}

type PeriodCount struct {
	Period string
	Count  int64
}

type PeriodHours struct {
	Period string
	Hours  float64
}

type PeriodStats struct {
	Period       string
	Count        int64
	TheaterCount int64
	Hours        float64
}

type TotalStats struct {
	Count int64
	Hours float64
}

type GenreCount struct {
	Name  string
	Count int64
}

type TheaterCount struct {
	InTheater bool
	Count     int64
}

type StudioStats struct {
	ID              int64
	Name            string
	LogoPath        string
	OriginCountry   string
	MovieCount      int64
	WatchCount      int64
	RatedMovieCount int64
	AverageRating   float64
}

type WatchlistStats struct {
	MovieCount          int
	AverageAgeDays      float64
	AddedThisMonth      int
	TotalRuntimeMinutes int64
	KnownRuntimeCount   int
	AgeBuckets          []PeriodCount
	OldestMovies        []WatchlistMovieAge
}

type WatchlistMovieAge struct {
	Movie   MovieItem
	AgeDays int64
}

type TopMovie struct {
	Title           string
	ID              int64
	PosterPath      string
	WatchCount      int64
	AverageRating   float64
	RatedWatchCount int64
}

type RewatchStats struct {
	UniqueMovieCount    int64
	RewatchedMovieCount int64
	RewatchCount        int64
}

type StreakStats struct {
	CurrentDays  int64
	LongestDays  int64
	LongestStart *time.Time
	LongestEnd   *time.Time
}

type DailyWatchCount struct {
	Date  time.Time
	Count int64
}

type ReleaseYearCount struct {
	Year  int
	Count int64
}

type TopCrewMember struct {
	ID              int64
	Name            string
	ProfilePath     string
	WatchCount      int64
	AverageRating   float64
	RatedMovieCount int64
}

type TopCrewRole string

const (
	TopCrewRoleDirector        TopCrewRole = "director"
	TopCrewRoleWriter          TopCrewRole = "writer"
	TopCrewRoleComposer        TopCrewRole = "composer"
	TopCrewRoleCinematographer TopCrewRole = "cinematographer"
)

type TopCrewMemberStat struct {
	RoleKey     TopCrewRole
	ID          int64
	Name        string
	ProfilePath string
	WatchCount  int64
}

type LanguageCount struct {
	Language   string
	WatchCount int64
}

type RuntimeMovie struct {
	ID             int64
	Title          string
	PosterPath     string
	RuntimeMinutes int64
}

type BudgetTier string

const (
	BudgetTierIndie       BudgetTier = "indie"
	BudgetTierMid         BudgetTier = "mid"
	BudgetTierBlockbuster BudgetTier = "blockbuster"
	BudgetTierUnknown     BudgetTier = "unknown"
)

func BudgetTierFromString(value string) BudgetTier {
	switch BudgetTier(value) {
	case BudgetTierIndie, BudgetTierMid, BudgetTierBlockbuster, BudgetTierUnknown:
		return BudgetTier(value)
	default:
		return BudgetTierUnknown
	}
}

type BudgetTierCount struct {
	Tier  BudgetTier
	Count int64
}

type MovieFinancial struct {
	ID         int64
	Title      string
	PosterPath string
	Budget     int64
	Revenue    int64
	ROI        float64
}

type TopActor struct {
	Name            string
	ID              int64
	ProfilePath     string
	WatchCount      int64
	Gender          int64
	AverageRating   float64
	RatedMovieCount int64
}

type MostWatchedDay struct {
	Date  time.Time
	Count int64
}

type DateRange struct {
	MinDate *time.Time
	MaxDate *time.Time
}
