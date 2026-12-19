package db

import (
	"context"
	"time"

	"github.com/marcosalvi-01/gowatch/internal/models"
)

type DB interface {
	Close() error
	Health() error

	// Movie catalog and metadata.
	GetMovieDetailsByID(ctx context.Context, movieID int64) (*models.MovieDetails, error)
	UpsertMovie(ctx context.Context, movie *models.MovieDetails) error
	GetPersonDetails(ctx context.Context, personID int64) (*models.PersonDetailsPage, time.Time, error)
	UpsertPersonDetails(ctx context.Context, person *models.PersonDetailsPage) error
	GetMovieRatings(ctx context.Context, movieID int64) (*models.MovieRatings, time.Time, error)
	UpsertMovieRatings(ctx context.Context, movieID int64, ratings *models.MovieRatings) error
	GetRelatedMovies(ctx context.Context, movieID int64, kind string) ([]models.Movie, time.Time, error)
	UpsertRelatedMovies(ctx context.Context, movieID int64, kind string, movies []models.Movie) error

	// Watched history and activity.
	InsertWatched(ctx context.Context, watched InsertWatched) error
	UpdateWatched(ctx context.Context, watched UpdateWatched) (int64, error)
	DeleteWatched(ctx context.Context, userID, watchedID int64) (int64, error)
	GetWatchedJoinMovie(ctx context.Context, userID int64) ([]models.WatchedMovie, error)
	GetWatchedMovieGenres(ctx context.Context, userID int64) (map[int64][]models.Genre, error)
	GetWatchedJoinMovieByID(ctx context.Context, userID, movieID int64) ([]models.WatchedMovie, error)
	GetWatchedMoviesByPerson(ctx context.Context, userID, personID int64) ([]models.PersonWatchMovieMatch, error)
	GetWatchedActors(ctx context.Context, userID int64) ([]models.TopActor, error)
	GetWatchedCrewMembers(ctx context.Context, userID int64) ([]models.TopCrewMemberStat, error)
	GetRatedPersonRanks(ctx context.Context, userID int64) ([]models.RatedPersonRank, error)
	GetRecentWatchedMovies(ctx context.Context, userID int64, limit int) ([]models.WatchedMovieInDay, error)
	GetWatchedCount(ctx context.Context, userID int64) (int64, error)
	GetWatchedDateRange(ctx context.Context, userID int64) (*models.DateRange, error)
	GetWatchedDates(ctx context.Context, userID int64) ([]time.Time, error)

	// Watched stats.
	GetWrappedWatches(ctx context.Context, userID int64, startDate, endDate time.Time) ([]models.WrappedWatch, error)
	GetWrappedMoviePeople(ctx context.Context, userID int64, startDate, endDate time.Time) ([]models.WrappedMoviePerson, error)
	GetWrappedGenres(ctx context.Context, userID int64, startDate, endDate time.Time) ([]models.GenreCount, error)
	GetWrappedActors(ctx context.Context, userID int64, startDate, endDate time.Time) ([]models.TopActor, error)
	GetWrappedDirectors(ctx context.Context, userID int64, startDate, endDate time.Time) ([]models.TopCrewMember, error)
	GetStudioStats(ctx context.Context, userID int64) ([]models.StudioStats, error)
	GetTotalWatchedStats(ctx context.Context, userID int64) (*models.TotalStats, error)
	GetWatchedStatsPerMonthLastYear(ctx context.Context, userID int64) ([]models.PeriodStats, error)
	GetWatchedPerYear(ctx context.Context, userID int64) ([]models.PeriodStats, error)
	GetWeekdayDistribution(ctx context.Context, userID int64) ([]models.PeriodCount, error)
	GetDailyWatchCountsLastYear(ctx context.Context, userID int64) ([]models.DailyWatchCount, error)
	GetRewatchStats(ctx context.Context, userID int64) (*models.RewatchStats, error)
	GetWatchedByGenre(ctx context.Context, userID int64) ([]models.GenreCount, error)
	GetTheaterVsHomeCount(ctx context.Context, userID int64) ([]models.TheaterCount, error)
	GetMostWatchedMovies(ctx context.Context, userID int64, limit int) ([]models.TopMovie, error)
	GetMostWatchedDay(ctx context.Context, userID int64) (*models.MostWatchedDay, error)
	GetTopLanguages(ctx context.Context, userID int64, limit int) ([]models.LanguageCount, error)
	GetReleaseYearDistribution(ctx context.Context, userID int64) ([]models.ReleaseYearCount, error)
	GetMonthlyGenreBreakdown(ctx context.Context, userID int64) ([]models.MonthlyGenreBreakdown, error)
	GetLongestWatchedMovie(ctx context.Context, userID int64) (*models.RuntimeMovie, error)
	GetShortestWatchedMovie(ctx context.Context, userID int64) (*models.RuntimeMovie, error)
	GetBudgetTierDistribution(ctx context.Context, userID int64) ([]models.BudgetTierCount, error)
	GetTopReturnOnInvestmentMovies(ctx context.Context, userID int64, limit int) ([]models.MovieFinancial, error)
	GetBiggestBudgetMovies(ctx context.Context, userID int64, limit int) ([]models.MovieFinancial, error)

	// Rating stats.
	GetRatingSummary(ctx context.Context, userID int64) (*models.RatingSummary, error)
	GetRatingDistribution(ctx context.Context, userID int64) ([]models.RatingBucketCount, error)
	GetMonthlyAverageRatingLastYear(ctx context.Context, userID int64) ([]models.PeriodRating, error)
	GetTheaterVsHomeAverageRating(ctx context.Context, userID int64) ([]models.TheaterRating, error)
	GetHighestRatedMovies(ctx context.Context, userID int64, limit int) ([]models.RatedMovie, error)
	GetMovieRatingComparisons(ctx context.Context, userID int64, minVoteCount int) ([]models.MovieRatingComparison, error)
	GetRatingVsTMDB(ctx context.Context, userID int64, minVoteCount int) (*models.RatingVsTMDB, error)
	GetRatingByReleaseDecade(ctx context.Context, userID int64) ([]models.DecadeRating, error)
	GetFavoriteDirectorsByRating(ctx context.Context, userID int64, minRatedMovies, limit int) ([]models.RatedPerson, error)
	GetFavoriteActorsByRating(ctx context.Context, userID int64, minRatedMovies, limit int) ([]models.RatedPerson, error)
	GetRewatchRatingDrift(ctx context.Context, userID int64, minRatedWatches, limit int) ([]models.RewatchRatingDrift, error)

	// Lists and watchlist.
	InsertList(ctx context.Context, list InsertList) (int64, error)
	GetList(ctx context.Context, userID, listID int64) (*models.List, error)
	GetAllLists(ctx context.Context, userID int64) ([]InsertList, error)
	ExportLists(ctx context.Context, userID int64) ([]models.List, error)
	AddMovieToList(ctx context.Context, userID int64, insertMovieList InsertMovieList) error
	UpsertMovieInList(ctx context.Context, userID int64, insertMovieList InsertMovieList) error
	UpdateListMoviePositions(ctx context.Context, userID, listID int64, movieIDs []int64) error
	UpdateListDisplaySort(ctx context.Context, userID, listID int64, displaySort models.ListMovieSort) error
	UpdateListDetails(ctx context.Context, userID, listID int64, name string, description *string) error
	DeleteListByID(ctx context.Context, userID, listID int64) error
	DeleteMovieFromList(ctx context.Context, userID, listID, movieID int64) error
	GetWatchlistID(ctx context.Context, userID int64) (int64, error)

	// Sessions.
	CreateSession(ctx context.Context, sessionID string, userID int64, expiresAt time.Time) error
	GetSession(ctx context.Context, sessionID string) (*models.Session, error)
	DeleteSession(ctx context.Context, sessionID string) error
	CleanupExpiredSessions(ctx context.Context) error

	// Users and authentication.
	CreateUser(ctx context.Context, email, name, passwordHash string) (*models.User, error)
	GetUserByEmail(ctx context.Context, email string) (*models.User, error)
	GetUserByID(ctx context.Context, userID int64) (*models.User, error)

	// User data maintenance and admin.
	AssignNilUserLists(ctx context.Context, userID *int64) error
	AssignNilUserWatched(ctx context.Context, userID *int64) error
	CountUsers(ctx context.Context) (int64, error)
	SetAdmin(ctx context.Context, userID int64) error
	GetAllUsersWithStats(ctx context.Context) ([]models.UserWithStats, error)
	DeleteUser(ctx context.Context, userID int64) error
	UpdateUserPassword(ctx context.Context, userID int64, passwordHash string) error
	UpdatePasswordResetRequired(ctx context.Context, userID int64, reset bool) error
}

const (
	MovieRelationshipRecommendations = "recommendations"
	MovieRelationshipSimilar         = "similar"
)

type InsertList struct {
	UserID      int64
	ID          int64
	Name        string
	Description *string
	IsWatchlist bool
	DisplaySort models.ListMovieSort
}

type InsertMovieList struct {
	MovieID   int64
	ListID    int64
	DateAdded time.Time
	Position  *int64
	Note      *string
}

type InsertWatched struct {
	UserID     int64
	MovieID    int64
	Date       time.Time
	InTheaters bool
	Rating     *float64
}

type UpdateWatched struct {
	ID         int64
	UserID     int64
	Date       time.Time
	InTheaters bool
	Rating     *float64
}
