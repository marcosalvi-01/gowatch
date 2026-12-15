package services

import (
	"cmp"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/marcosalvi-01/gowatch/db"
	"github.com/marcosalvi-01/gowatch/internal/common"
	"github.com/marcosalvi-01/gowatch/internal/models"
	"github.com/marcosalvi-01/gowatch/logging"
	"golang.org/x/sync/errgroup"
)

const (
	MaxGenresDisplayed        = 11
	minFavoriteDirectorMovies = models.MinimumRatedMoviesForRanking
	minFavoriteActorMovies    = models.MinimumRatedMoviesForRanking
	minRewatchRatedWatches    = 2
	minTMDBVoteCount          = 100
	ratingBucketSize          = 0.5
	maxMovieRating            = 5.0
	personRoleActor           = "actor"
)

var (
	ErrWatchedEntryConflict = errors.New("watched entry conflict")
	ErrWatchedEntryNotFound = errors.New("watched entry not found")
)

// WatchedService handles user's watched movie tracking
type WatchedService struct {
	db           db.DB
	listService  *ListService
	movieService *MovieService
	log          *slog.Logger
}

func NewWatchedService(db db.DB, listService *ListService, movieService *MovieService) *WatchedService {
	if db == nil {
		panic("database is required")
	}
	if listService == nil {
		panic("list service is required")
	}
	if movieService == nil {
		panic("movie service is required")
	}

	log := logging.Get("watched service")
	log.Debug("creating new WatchedService instance")
	return &WatchedService{
		db:           db,
		listService:  listService,
		movieService: movieService,
		log:          log,
	}
}

func (s *WatchedService) AddWatched(ctx context.Context, movieID int64, date time.Time, inTheaters bool, rating *float64) error {
	if movieID <= 0 {
		return fmt.Errorf("AddWatched: invalid movie ID")
	}
	var err error
	rating, err = normalizeWatchedRating(rating)
	if err != nil {
		return fmt.Errorf("AddWatched: %w", err)
	}
	user, err := common.GetUser(ctx)
	if err != nil {
		s.log.Error("AddWatched: failed to get user", "error", err)
		return fmt.Errorf("AddWatched: failed to get user: %w", err)
	}

	s.log.Debug("AddWatched: adding watched movie", "movieID", movieID, "date", date, "inTheaters", inTheaters, "rating", rating, "userID", user.ID)

	err = s.db.InsertWatched(ctx, db.InsertWatched{
		UserID:     user.ID,
		MovieID:    movieID,
		Date:       date,
		InTheaters: inTheaters,
		Rating:     rating,
	})
	if err != nil {
		s.log.Error("AddWatched: failed to insert watched entry", "movieID", movieID, "error", err, "userID", user.ID)
		return fmt.Errorf("AddWatched: failed to record watched entry: %w", err)
	}

	err = s.listService.RemoveMovieFromWatchlist(ctx, movieID)
	if err != nil {
		s.log.Warn("AddWatched: failed to auto-remove movie from watchlist after marking as watched", "movieID", movieID, "error", err)
		// don't stop on fail
	}

	s.log.Info("AddWatched: successfully added watched movie", "movieID", movieID, "userID", user.ID)
	return nil
}

func (s *WatchedService) UpdateWatchedEntry(ctx context.Context, watchedID int64, date time.Time, inTheaters bool, rating *float64) (int64, error) {
	if watchedID <= 0 {
		return 0, fmt.Errorf("UpdateWatchedEntry: invalid watched ID")
	}

	var err error
	rating, err = normalizeWatchedRating(rating)
	if err != nil {
		return 0, fmt.Errorf("UpdateWatchedEntry: %w", err)
	}

	user, err := common.GetUser(ctx)
	if err != nil {
		s.log.Error("UpdateWatchedEntry: failed to get user", "error", err)
		return 0, fmt.Errorf("UpdateWatchedEntry: failed to get user: %w", err)
	}

	s.log.Debug("UpdateWatchedEntry: updating watched movie", "watchedID", watchedID, "date", date, "inTheaters", inTheaters, "rating", rating, "userID", user.ID)

	movieID, err := s.db.UpdateWatched(ctx, db.UpdateWatched{
		ID:         watchedID,
		UserID:     user.ID,
		Date:       date,
		InTheaters: inTheaters,
		Rating:     rating,
	})
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrWatchedEntryNotFound
	}
	if err != nil && strings.Contains(err.Error(), "UNIQUE constraint failed") {
		return 0, ErrWatchedEntryConflict
	}
	if err != nil {
		s.log.Error("UpdateWatchedEntry: failed to update watched entry", "watchedID", watchedID, "error", err, "userID", user.ID)
		return 0, fmt.Errorf("UpdateWatchedEntry: failed to update watched entry: %w", err)
	}

	s.log.Info("UpdateWatchedEntry: successfully updated watched movie", "watchedID", watchedID, "movieID", movieID, "userID", user.ID)
	return movieID, nil
}

func (s *WatchedService) DeleteWatchedEntry(ctx context.Context, watchedID int64) (int64, error) {
	if watchedID <= 0 {
		return 0, fmt.Errorf("DeleteWatchedEntry: invalid watched ID")
	}

	user, err := common.GetUser(ctx)
	if err != nil {
		s.log.Error("DeleteWatchedEntry: failed to get user", "error", err)
		return 0, fmt.Errorf("DeleteWatchedEntry: failed to get user: %w", err)
	}

	s.log.Debug("DeleteWatchedEntry: deleting watched movie", "watchedID", watchedID, "userID", user.ID)

	movieID, err := s.db.DeleteWatched(ctx, user.ID, watchedID)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrWatchedEntryNotFound
	}
	if err != nil {
		s.log.Error("DeleteWatchedEntry: failed to delete watched entry", "watchedID", watchedID, "error", err, "userID", user.ID)
		return 0, fmt.Errorf("DeleteWatchedEntry: failed to delete watched entry: %w", err)
	}

	s.log.Info("DeleteWatchedEntry: successfully deleted watched movie", "watchedID", watchedID, "movieID", movieID, "userID", user.ID)
	return movieID, nil
}

func (s *WatchedService) GetWatchedHistory(ctx context.Context) ([]models.WatchedMovie, error) {
	user, err := common.GetUser(ctx)
	if err != nil {
		return nil, fmt.Errorf("get user for watched history: %w", err)
	}

	movies, err := s.db.GetWatchedJoinMovie(ctx, user.ID)
	if err != nil {
		return nil, fmt.Errorf("get watched history: %w", err)
	}
	genres, err := s.db.GetWatchedMovieGenres(ctx, user.ID)
	if err != nil {
		return nil, fmt.Errorf("get watched history genres: %w", err)
	}
	for i := range movies {
		movies[i].MovieDetails.Genres = genres[movies[i].MovieDetails.Movie.ID]
	}
	slices.SortFunc(movies, func(a, b models.WatchedMovie) int {
		return cmp.Or(a.Date.Compare(b.Date), cmp.Compare(a.ID, b.ID))
	})
	seen := make(map[int64]bool)
	for i := range movies {
		id := movies[i].MovieDetails.Movie.ID
		movies[i].IsRewatch = seen[id]
		seen[id] = true
	}
	return movies, nil
}

func (s *WatchedService) GetAllWatchedMoviesInDay(ctx context.Context) ([]models.WatchedMoviesInDay, error) {
	s.log.Debug("GetAllWatchedMoviesInDay: retrieving all watched movies grouped by day")

	user, err := common.GetUser(ctx)
	if err != nil {
		s.log.Error("GetAllWatchedMoviesInDay: failed to get user", "error", err)
		return nil, fmt.Errorf("GetAllWatchedMoviesInDay: failed to get user: %w", err)
	}

	movies, err := s.db.GetWatchedJoinMovie(ctx, user.ID)
	if err != nil {
		s.log.Error("GetAllWatchedMoviesInDay: failed to fetch watched movies from database", "error", err)
		return nil, fmt.Errorf("GetAllWatchedMoviesInDay: failed to fetch watched join movie: %w", err)
	}

	s.log.Debug("GetAllWatchedMoviesInDay: fetched watched movies from database", "count", len(movies))

	sort.Slice(movies, func(i, j int) bool {
		return movies[i].Date.After(movies[j].Date)
	})

	var out []models.WatchedMoviesInDay
	for _, m := range movies {
		d := m.Date.Truncate(24 * time.Hour)
		if len(out) == 0 || !d.Equal(out[len(out)-1].Date) {
			out = append(out, models.WatchedMoviesInDay{Date: d})
		}
		out[len(out)-1].Movies = append(out[len(out)-1].Movies, models.WatchedMovieInDay{
			MovieDetails: m.MovieDetails,
			InTheaters:   m.InTheaters,
			Rating:       m.Rating,
		})
	}

	s.log.Debug("GetAllWatchedMoviesInDay: grouped movies by day", "dayCount", len(out))
	return out, nil
}

func (s *WatchedService) ImportWatched(ctx context.Context, movies models.ImportWatchedMoviesLog) error {
	totalMovies := 0
	for _, importMovie := range movies {
		totalMovies += len(importMovie.Movies)
	}

	s.log.Info("ImportWatched: starting watched movies import", "totalDays", len(movies), "totalMovies", totalMovies)

	for _, importMovie := range movies {
		for _, movieRef := range importMovie.Movies {
			_, err := s.movieService.GetMovieDetails(ctx, movieRef.MovieID)
			if err != nil {
				s.log.Error("ImportWatched: failed to fetch movie details", "movieID", movieRef.MovieID, "date", importMovie.Date, "error", err)
				continue
			}

			err = s.AddWatched(ctx, movieRef.MovieID, importMovie.Date, movieRef.InTheaters, movieRef.Rating)
			if err != nil {
				s.log.Error("ImportWatched: failed to import movie", "movieID", movieRef.MovieID, "date", importMovie.Date, "error", err)
				continue
			}
		}
	}

	s.log.Info("ImportWatched: completed watched movies import", "totalMovies", totalMovies)
	return nil
}

// ImportAll imports both watched movies and lists from combined format
func (s *WatchedService) ImportAll(ctx context.Context, data models.ImportAllData) error {
	s.log.Info("ImportAll: starting combined import", "watchedDays", len(data.Watched), "lists", len(data.Lists))

	// Import watched movies first
	if len(data.Watched) > 0 {
		if err := s.ImportWatched(ctx, data.Watched); err != nil {
			s.log.Error("ImportAll: failed to import watched movies", "error", err)
		}
	}

	// Import lists
	if len(data.Lists) > 0 {
		if err := s.listService.ImportLists(ctx, data.Lists); err != nil {
			s.log.Error("ImportAll: failed to import lists", "error", err)
			return fmt.Errorf("ImportAll: failed to import lists: %w", err)
		}
	}

	s.log.Info("ImportAll: successfully imported all data")
	return nil
}

func (s *WatchedService) ExportWatched(ctx context.Context) (models.ImportWatchedMoviesLog, error) {
	s.log.Debug("ExportWatched: starting watched movies export")

	watched, err := s.GetAllWatchedMoviesInDay(ctx)
	if err != nil {
		s.log.Error("ExportWatched: failed to get watched movies for export", "error", err)
		return nil, fmt.Errorf("ExportWatched: failed to get all watched movies for export: %w", err)
	}

	s.log.Debug("ExportWatched: retrieved watched movies for export", "dayCount", len(watched))

	export := make(models.ImportWatchedMoviesLog, len(watched))
	totalMovies := 0

	for i, w := range watched {
		ids := make([]models.ImportWatchedMovieRef, len(w.Movies))
		for j, movieDetails := range w.Movies {
			ids[j] = models.ImportWatchedMovieRef{
				MovieID:    movieDetails.MovieDetails.Movie.ID,
				InTheaters: movieDetails.InTheaters,
				Rating:     movieDetails.Rating,
			}
		}
		totalMovies += len(w.Movies)
		export[i] = models.ImportWatchedMoviesEntry{
			Date:   w.Date,
			Movies: ids,
		}
	}

	s.log.Info("ExportWatched: successfully exported watched movies", "dayCount", len(export), "totalMovies", totalMovies)
	return export, nil
}

func (s *WatchedService) GetWatchedMovieRecordsByID(ctx context.Context, movieID int64) (models.WatchedMovieRecords, error) {
	s.log.Debug("GetWatchedMovieRecordsByID: get watch records", "movieID", movieID)

	user, err := common.GetUser(ctx)
	if err != nil {
		s.log.Error("GetWatchedMovieRecordsByID: failed to get user", "error", err)
		return models.WatchedMovieRecords{}, fmt.Errorf("GetWatchedMovieRecordsByID: failed to get user: %w", err)
	}

	rows, err := s.db.GetWatchedJoinMovieByID(ctx, user.ID, movieID)
	if errors.Is(err, sql.ErrNoRows) || len(rows) == 0 {
		return models.WatchedMovieRecords{}, nil
	}
	if err != nil {
		s.log.Error("GetWatchedMovieRecordsByID: db query failed", "movieID", movieID, "error", err)
		return models.WatchedMovieRecords{}, fmt.Errorf("GetWatchedMovieRecordsByID: get watched records: %w", err)
	}

	rec := models.WatchedMovieRecords{
		MovieDetails: rows[0].MovieDetails, // same in every row
		Records:      make([]models.WatchedMovieRecord, 0, len(rows)),
	}
	for _, r := range rows {
		rec.Records = append(rec.Records, models.WatchedMovieRecord{
			ID:         r.ID,
			Date:       r.Date,
			InTheaters: r.InTheaters,
			Rating:     r.Rating,
		})
	}

	return rec, nil
}

func normalizeWatchedRating(rating *float64) (*float64, error) {
	if rating == nil {
		return nil, nil
	}
	if *rating < 0 || *rating > maxMovieRating {
		return nil, fmt.Errorf("rating must be between 0 and 5")
	}
	if *rating == 0 {
		return nil, nil
	}
	return rating, nil
}

func (s *WatchedService) GetPersonWatchActivity(ctx context.Context, personID int64) (models.PersonWatchActivity, error) {
	s.log.Debug("GetPersonWatchActivity: get person watch activity", "personID", personID)

	if personID <= 0 {
		return models.PersonWatchActivity{}, fmt.Errorf("GetPersonWatchActivity: invalid person ID")
	}

	user, err := common.GetUser(ctx)
	if err != nil {
		s.log.Error("GetPersonWatchActivity: failed to get user", "error", err)
		return models.PersonWatchActivity{}, fmt.Errorf("GetPersonWatchActivity: failed to get user: %w", err)
	}

	movies, err := s.db.GetWatchedMoviesByPerson(ctx, user.ID, personID)
	if err != nil {
		s.log.Error("GetPersonWatchActivity: db query failed", "personID", personID, "error", err)
		return models.PersonWatchActivity{}, fmt.Errorf("GetPersonWatchActivity: get watched movies by person: %w", err)
	}

	activity := models.PersonWatchActivity{
		Movies: []models.PersonWatchedMovie{},
		Ranks:  []models.PersonWatchRank{},
	}
	movieIndexByID := make(map[int64]int, len(movies))

	for _, movie := range movies {
		index, exists := movieIndexByID[movie.ID]
		if !exists {
			movieIndexByID[movie.ID] = len(activity.Movies)
			activity.Movies = append(activity.Movies, models.PersonWatchedMovie{
				ID:              movie.ID,
				Title:           movie.Title,
				PosterPath:      movie.PosterPath,
				WatchCount:      movie.WatchCount,
				LastWatchedDate: movie.LastWatchedDate,
				Roles:           []models.PersonWatchRole{},
			})
			index = len(activity.Movies) - 1
		}

		activity.Movies[index].Roles = appendUniquePersonWatchRole(activity.Movies[index].Roles, movie.Role)
	}

	for _, movie := range activity.Movies {
		activity.TotalWatchCount += movie.WatchCount
		if personWatchedMovieHasRoleKind(movie, models.PersonWatchRoleKindActing) {
			activity.ActingMovieCount++
		}
		if personWatchedMovieHasRoleKind(movie, models.PersonWatchRoleKindCrew) {
			activity.CrewMovieCount++
		}
	}

	actorGender := int64(0)
	if activity.ActingMovieCount > 0 {
		actors, err := s.db.GetWatchedActors(ctx, user.ID)
		if err != nil {
			s.log.Error("GetPersonWatchActivity: failed to get watched actors", "personID", personID, "error", err)
			return models.PersonWatchActivity{}, fmt.Errorf("GetPersonWatchActivity: get watched actors: %w", err)
		}

		activity.ActorRank, actorGender = watchedActorRankByGender(actors, personID)
	}

	if activity.CrewMovieCount > 0 {
		crewMembers, err := s.db.GetWatchedCrewMembers(ctx, user.ID)
		if err != nil {
			s.log.Error("GetPersonWatchActivity: failed to get watched crew members", "personID", personID, "error", err)
			return models.PersonWatchActivity{}, fmt.Errorf("GetPersonWatchActivity: get watched crew members: %w", err)
		}

		crewRanks := watchedCrewMemberRanks(crewMembers)
		for _, role := range models.PersonRoles {
			if role.WatchRole == "" {
				continue
			}
			appendPersonWatchRank(&activity, role.Key, role.Label, crewRanks[role.WatchRole][personID], "")
		}
	}
	mostWatchedLabel := ""
	switch actorGender {
	case tmdbGenderFemale:
		mostWatchedLabel = "Most watched female actors"
	case tmdbGenderMale:
		mostWatchedLabel = "Most watched male actors"
	}
	appendPersonWatchRank(&activity, personRoleActor, "Actor", activity.ActorRank, mostWatchedLabel)

	if len(activity.Ranks) > 0 {
		ratedRanks, err := s.db.GetRatedPersonRanks(ctx, user.ID)
		if err != nil {
			s.log.Error("GetPersonWatchActivity: failed to get rated person ranks", "personID", personID, "error", err)
			return models.PersonWatchActivity{}, fmt.Errorf("GetPersonWatchActivity: get rated person ranks: %w", err)
		}
		applyFavoritePersonRanks(activity.Ranks, ratedPersonRanksByRole(ratedRanks), personID)
	}

	return activity, nil
}

func appendPersonWatchRank(activity *models.PersonWatchActivity, role, label string, rank *int64, mostWatchedLabel string) {
	if rank == nil {
		return
	}

	activity.Ranks = append(activity.Ranks, models.PersonWatchRank{
		Role:             role,
		Label:            label,
		MostWatchedRank:  rank,
		MostWatchedLabel: mostWatchedLabel,
	})
}

func applyFavoritePersonRanks(ranks []models.PersonWatchRank, ratedRanks map[string]map[int64]ratedPersonRankEntry, personID int64) {
	for i := range ranks {
		minRatedMovies := int64(0)
		if role, ok := models.PersonRoleDefinitionByKey(ranks[i].Role); ok {
			minRatedMovies = role.MinimumRatings
		}
		if ranks[i].Role == personRoleActor {
			minRatedMovies = minFavoriteActorMovies
		}

		person, ok := ratedRanks[ranks[i].Role][personID]
		if !ok || person.RatedMovieCount < minRatedMovies {
			continue
		}

		ranks[i].FavoriteRank = person.Rank
		ranks[i].FavoriteAverageRating = person.AverageRating
		ranks[i].FavoriteRatedMovieCount = person.RatedMovieCount
	}
}

type ratedPersonRankEntry struct {
	Rank            *int64
	AverageRating   float64
	RatedMovieCount int64
}

func ratedPersonRanksByRole(ranks []models.RatedPersonRank) map[string]map[int64]ratedPersonRankEntry {
	result := make(map[string]map[int64]ratedPersonRankEntry)
	currentRank := make(map[string]int64)
	previousAverage := make(map[string]float64)
	for _, person := range ranks {
		minimumRatings := int64(2)
		if role, ok := models.PersonRoleDefinitionByKey(person.RoleKey); ok {
			minimumRatings = role.MinimumRatings
		}
		if person.RoleKey == personRoleActor {
			minimumRatings = minFavoriteActorMovies
		}
		if person.RatedMovieCount < minimumRatings {
			continue
		}
		if _, ok := result[person.RoleKey]; !ok {
			result[person.RoleKey] = make(map[int64]ratedPersonRankEntry)
			currentRank[person.RoleKey] = 1
			previousAverage[person.RoleKey] = person.AverageRating
		} else if person.AverageRating < previousAverage[person.RoleKey] {
			currentRank[person.RoleKey]++
			previousAverage[person.RoleKey] = person.AverageRating
		}
		rank := currentRank[person.RoleKey]
		result[person.RoleKey][person.ID] = ratedPersonRankEntry{
			Rank:            &rank,
			AverageRating:   person.AverageRating,
			RatedMovieCount: person.RatedMovieCount,
		}
	}
	return result
}

func appendUniquePersonWatchRole(existing []models.PersonWatchRole, role models.PersonWatchRole) []models.PersonWatchRole {
	for _, existingRole := range existing {
		if existingRole.Kind == role.Kind && existingRole.Label == role.Label {
			return existing
		}
	}

	return append(existing, role)
}

func personWatchedMovieHasRoleKind(movie models.PersonWatchedMovie, kind models.PersonWatchRoleKind) bool {
	for _, role := range movie.Roles {
		if role.Kind == kind {
			return true
		}
	}

	return false
}

func (s *WatchedService) GetWatchedCount(ctx context.Context) (int64, error) {
	user, err := common.GetUser(ctx)
	if err != nil {
		s.log.Error("GetWatchedCount: failed to get user", "error", err)
		return 0, fmt.Errorf("GetWatchedCount: failed to get user: %w", err)
	}

	count, err := s.db.GetWatchedCount(ctx, user.ID)
	if err != nil {
		return 0, fmt.Errorf("GetWatchedCount: failed to get watched count from db: %w", err)
	}

	s.log.Debug("GetWatchedCount: retrieved watched count", "count", count)

	return count, nil
}

func (s *WatchedService) GetRecentWatchedMovies(ctx context.Context, limit int) ([]models.WatchedMovieInDay, error) {
	s.log.Debug("GetRecentWatchedMovies: retrieving recent watched movies", "limit", limit)

	user, err := common.GetUser(ctx)
	if err != nil {
		s.log.Error("GetRecentWatchedMovies: failed to get user", "error", err)
		return nil, fmt.Errorf("GetRecentWatchedMovies: failed to get user: %w", err)
	}

	result, err := s.db.GetRecentWatchedMovies(ctx, user.ID, limit)
	if err != nil {
		s.log.Error("GetRecentWatchedMovies: failed to fetch recent watched movies from database", "error", err)
		return nil, fmt.Errorf("GetRecentWatchedMovies: failed to fetch recent watched movies: %w", err)
	}

	s.log.Debug("GetRecentWatchedMovies: retrieved recent watched movies", "count", len(result))
	return result, nil
}

func (s *WatchedService) GetDailyWatchCountsLastYear(ctx context.Context) ([]models.DailyWatchCount, error) {
	s.log.Debug("GetDailyWatchCountsLastYear: retrieving daily watch counts")

	user, err := common.GetUser(ctx)
	if err != nil {
		s.log.Error("GetDailyWatchCountsLastYear: failed to get user", "error", err)
		return nil, fmt.Errorf("GetDailyWatchCountsLastYear: failed to get user: %w", err)
	}

	data, err := s.db.GetDailyWatchCountsLastYear(ctx, user.ID)
	if err != nil {
		s.log.Error("GetDailyWatchCountsLastYear: failed to retrieve daily watch counts", "error", err)
		return nil, fmt.Errorf("GetDailyWatchCountsLastYear: failed to get daily watch counts: %w", err)
	}

	s.log.Debug("GetDailyWatchCountsLastYear: retrieved daily watch counts", "count", len(data))
	return data, nil
}

//nolint:gocyclo // Coordinates many parallel stats fetches in one place. Mostly boilerplate
func (s *WatchedService) GetWatchedStats(ctx context.Context, limit int) (*models.WatchedStats, error) {
	start := time.Now()
	s.log.Debug("GetWatchedStats: starting stats calculation", "limit", limit)

	user, err := common.GetUser(ctx)
	if err != nil {
		s.log.Error("GetWatchedStats: failed to get user", "error", err)
		return nil, fmt.Errorf("GetWatchedStats: failed to get user: %w", err)
	}

	stats := &models.WatchedStats{}
	g, ctx := errgroup.WithContext(ctx)

	var totalStats *models.TotalStats
	var statsPerMonth []models.PeriodStats
	var allActors []models.TopActor
	actorWatchCounts := make(map[int64]int64)
	directorWatchCounts := make(map[int64]int64)
	var dateRange *models.DateRange
	var rewatchStats *models.RewatchStats
	var watchedDates []time.Time
	var ratingSummary *models.RatingSummary
	var ratingVsTMDB *models.RatingVsTMDB
	var ratingDistribution []models.RatingBucketCount
	var monthlyAverageRating []models.PeriodRating
	var theaterVsHomeAverageRating []models.TheaterRating
	var highestRatedMovies []models.RatedMovie
	var ratingByReleaseDecade []models.DecadeRating
	var favoriteDirectorsByRating []models.RatedPerson
	var favoriteActorsByRating []models.RatedPerson
	var rewatchRatingDrift []models.RewatchRatingDrift

	g.Go(func() error {
		watchlist, err := s.getWatchlistStats(ctx, limit, time.Now())
		if err != nil {
			return err
		}
		stats.Watchlist = watchlist
		return nil
	})

	g.Go(func() error {
		studios, err := s.db.GetStudioStats(ctx, user.ID)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get studio stats: %w", err)
		}
		stats.Studios = studios
		return nil
	})

	// Total Stats (Count & Hours)
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching total stats")
		t := time.Now()
		totalStats, err = s.db.GetTotalWatchedStats(ctx, user.ID)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get total stats: %w", err)
		}
		s.log.Debug("GetWatchedStats: total stats fetched", "count", totalStats.Count, "hours", totalStats.Hours, "duration", time.Since(t).String())
		return nil
	})

	// Rewatch Stats
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching rewatch stats")
		t := time.Now()
		rewatchStats, err = s.db.GetRewatchStats(ctx, user.ID)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get rewatch stats: %w", err)
		}
		s.log.Debug("GetWatchedStats: rewatch stats fetched", "duration", time.Since(t).String())
		return nil
	})

	// Theater vs Home
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching theater vs home")
		t := time.Now()
		stats.TheaterVsHome, err = s.db.GetTheaterVsHomeCount(ctx, user.ID)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get theater vs home counts: %w", err)
		}
		s.log.Debug("GetWatchedStats: theater vs home fetched", "count", len(stats.TheaterVsHome), "duration", time.Since(t).String())
		return nil
	})

	// Monthly Stats (Count & Hours)
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching monthly stats")
		t := time.Now()
		statsPerMonth, err = s.db.GetWatchedStatsPerMonthLastYear(ctx, user.ID)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get monthly stats: %w", err)
		}
		s.log.Debug("GetWatchedStats: monthly stats fetched", "count", len(statsPerMonth), "duration", time.Since(t).String())
		return nil
	})

	// Yearly Stats
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching yearly stats")
		t := time.Now()
		stats.YearlyAllTime, err = s.db.GetWatchedPerYear(ctx, user.ID)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get yearly stats: %w", err)
		}
		s.log.Debug("GetWatchedStats: yearly stats fetched", "count", len(stats.YearlyAllTime), "duration", time.Since(t).String())
		return nil
	})

	// Weekday Distribution
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching weekday distribution")
		t := time.Now()
		stats.WeekdayDistribution, err = s.db.GetWeekdayDistribution(ctx, user.ID)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get weekday distribution: %w", err)
		}
		s.log.Debug("GetWatchedStats: weekday distribution fetched", "count", len(stats.WeekdayDistribution), "duration", time.Since(t).String())
		return nil
	})

	// Daily Watch Counts (Last Year) - used for calendar heatmap
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching daily watch counts for last year")
		t := time.Now()
		stats.DailyWatchCountsLastYear, err = s.db.GetDailyWatchCountsLastYear(ctx, user.ID)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get daily watch counts last year: %w", err)
		}
		s.log.Debug("GetWatchedStats: daily watch counts for last year fetched", "count", len(stats.DailyWatchCountsLastYear), "duration", time.Since(t).String())
		return nil
	})

	// Genres
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching genres")
		t := time.Now()
		stats.Genres, err = s.getGenres(ctx)
		if err != nil {
			return err
		}
		s.log.Debug("GetWatchedStats: genres fetched", "count", len(stats.Genres), "duration", time.Since(t).String())
		return nil
	})

	// Most Watched Movies
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching most watched movies")
		t := time.Now()
		stats.MostWatchedMovies, err = s.db.GetMostWatchedMovies(ctx, user.ID, limit)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get most watched movies: %w", err)
		}
		s.log.Debug("GetWatchedStats: most watched movies fetched", "count", len(stats.MostWatchedMovies), "duration", time.Since(t).String())
		return nil
	})

	// Most Watched Day
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching most watched day")
		t := time.Now()
		stats.MostWatchedDay, err = s.getMostWatchedDay(ctx)
		if err != nil {
			return err
		}
		s.log.Debug("GetWatchedStats: most watched day fetched", "duration", time.Since(t).String())
		return nil
	})

	// Most Watched Actors
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching most watched actors")
		t := time.Now()
		actors, err := s.db.GetWatchedActors(ctx, user.ID)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get watched actors: %w", err)
		}

		allActors = make([]models.TopActor, 0, len(actors))
		for _, actor := range actors {
			actorWatchCounts[actor.ID] = actor.WatchCount
		}
		allActors = append(allActors, limitTopActorsByGender(actors, tmdbGenderMale, limit)...)
		allActors = append(allActors, limitTopActorsByGender(actors, tmdbGenderFemale, limit)...)
		s.log.Debug("GetWatchedStats: most watched actors fetched", "count", len(allActors), "duration", time.Since(t).String())
		return nil
	})

	// Top Crew
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching top crew members")
		t := time.Now()
		crewMembers, err := s.db.GetWatchedCrewMembers(ctx, user.ID)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get watched crew members: %w", err)
		}

		stats.TopDirectors = filterTopCrewMembersByRole(crewMembers, models.TopCrewRoleDirector, limit)
		for _, member := range crewMembers {
			if member.RoleKey == models.TopCrewRoleDirector {
				directorWatchCounts[member.ID] = member.WatchCount
			}
		}
		ratedRanks, err := s.db.GetRatedPersonRanks(ctx, user.ID)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get rated crew ranks: %w", err)
		}
		stats.TopWriters, stats.Ratings.FavoriteWriters = crewRatingStats(crewMembers, ratedRanks, models.TopCrewRoleWriter, limit)
		stats.TopComposers, stats.Ratings.FavoriteComposers = crewRatingStats(crewMembers, ratedRanks, models.TopCrewRoleComposer, limit)
		stats.TopCinematographers, stats.Ratings.FavoriteCinematographers = crewRatingStats(crewMembers, ratedRanks, models.TopCrewRoleCinematographer, limit)
		s.log.Debug(
			"GetWatchedStats: top crew members fetched",
			"directors", len(stats.TopDirectors),
			"writers", len(stats.TopWriters),
			"composers", len(stats.TopComposers),
			"cinematographers", len(stats.TopCinematographers),
			"duration", time.Since(t).String(),
		)
		return nil
	})

	// Top Languages
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching top languages")
		t := time.Now()
		stats.TopLanguages, err = s.db.GetTopLanguages(ctx, user.ID, limit)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get top languages: %w", err)
		}
		s.log.Debug("GetWatchedStats: top languages fetched", "count", len(stats.TopLanguages), "duration", time.Since(t).String())
		return nil
	})

	// Release Year Distribution
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching release year distribution")
		t := time.Now()
		stats.ReleaseYearDistribution, err = s.db.GetReleaseYearDistribution(ctx, user.ID)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get release year distribution: %w", err)
		}
		s.log.Debug("GetWatchedStats: release year distribution fetched", "count", len(stats.ReleaseYearDistribution), "duration", time.Since(t).String())
		return nil
	})

	// Longest Watched Movie
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching longest watched movie")
		t := time.Now()
		stats.LongestMovieWatched, err = s.getLongestWatchedMovie(ctx)
		if err != nil {
			return err
		}
		s.log.Debug("GetWatchedStats: longest watched movie fetched", "duration", time.Since(t).String())
		return nil
	})

	// Shortest Watched Movie
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching shortest watched movie")
		t := time.Now()
		stats.ShortestMovieWatched, err = s.getShortestWatchedMovie(ctx)
		if err != nil {
			return err
		}
		s.log.Debug("GetWatchedStats: shortest watched movie fetched", "duration", time.Since(t).String())
		return nil
	})

	// Budget Tier Distribution
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching budget tier distribution")
		t := time.Now()
		stats.BudgetTierDistribution, err = s.getBudgetTierDistribution(ctx)
		if err != nil {
			return err
		}
		s.log.Debug("GetWatchedStats: budget tier distribution fetched", "count", len(stats.BudgetTierDistribution), "duration", time.Since(t).String())
		return nil
	})

	// Top Return on Investment Movies
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching top return on investment movies")
		t := time.Now()
		stats.TopReturnOnInvestmentMovies, err = s.getTopReturnOnInvestmentMovies(ctx, limit)
		if err != nil {
			return err
		}
		s.log.Debug("GetWatchedStats: top return on investment movies fetched", "count", len(stats.TopReturnOnInvestmentMovies), "duration", time.Since(t).String())
		return nil
	})

	// Biggest Budget Movies
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching biggest budget movies")
		t := time.Now()
		stats.BiggestBudgetMovies, err = s.getBiggestBudgetMovies(ctx, limit)
		if err != nil {
			return err
		}
		s.log.Debug("GetWatchedStats: biggest budget movies fetched", "count", len(stats.BiggestBudgetMovies), "duration", time.Since(t).String())
		return nil
	})

	// Monthly Genre Breakdown
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching monthly genre breakdown")
		t := time.Now()
		stats.MonthlyGenreBreakdown, err = s.getMonthlyGenreBreakdown(ctx)
		if err != nil {
			return err
		}
		s.log.Debug("GetWatchedStats: monthly genre breakdown fetched", "count", len(stats.MonthlyGenreBreakdown), "duration", time.Since(t).String())
		return nil
	})

	// Rating Summary
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching rating summary")
		t := time.Now()
		ratingSummary, err = s.db.GetRatingSummary(ctx, user.ID)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get rating summary: %w", err)
		}
		s.log.Debug("GetWatchedStats: rating summary fetched", "duration", time.Since(t).String())
		return nil
	})

	// Rating Distribution
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching rating distribution")
		t := time.Now()
		ratingDistribution, err = s.getRatingDistribution(ctx)
		if err != nil {
			return err
		}
		s.log.Debug("GetWatchedStats: rating distribution fetched", "count", len(ratingDistribution), "duration", time.Since(t).String())
		return nil
	})

	// Monthly Average Rating
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching monthly average rating")
		t := time.Now()
		monthlyAverageRating, err = s.db.GetMonthlyAverageRatingLastYear(ctx, user.ID)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get monthly average rating: %w", err)
		}
		s.log.Debug("GetWatchedStats: monthly average rating fetched", "count", len(monthlyAverageRating), "duration", time.Since(t).String())
		return nil
	})

	// Theater vs Home Average Rating
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching theater vs home average rating")
		t := time.Now()
		theaterVsHomeAverageRating, err = s.db.GetTheaterVsHomeAverageRating(ctx, user.ID)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get theater vs home average rating: %w", err)
		}
		s.log.Debug("GetWatchedStats: theater vs home average rating fetched", "count", len(theaterVsHomeAverageRating), "duration", time.Since(t).String())
		return nil
	})

	// Highest Rated Movies
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching highest rated movies")
		t := time.Now()
		highestRatedMovies, err = s.db.GetHighestRatedMovies(ctx, user.ID, limit)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get highest rated movies: %w", err)
		}
		s.log.Debug("GetWatchedStats: highest rated movies fetched", "count", len(highestRatedMovies), "duration", time.Since(t).String())
		return nil
	})

	// Cached movie rating comparisons
	g.Go(func() error {
		comparisons, err := s.db.GetMovieRatingComparisons(ctx, user.ID, minTMDBVoteCount)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get movie rating comparisons: %w", err)
		}
		stats.Ratings.MovieComparisons = comparisons
		return nil
	})

	// Rating vs TMDB
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching rating vs TMDB")
		t := time.Now()
		ratingVsTMDB, err = s.db.GetRatingVsTMDB(ctx, user.ID, minTMDBVoteCount)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get rating vs TMDB: %w", err)
		}
		s.log.Debug("GetWatchedStats: rating vs TMDB fetched", "duration", time.Since(t).String())
		return nil
	})

	// Rating by Release Decade
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching rating by release decade")
		t := time.Now()
		ratingByReleaseDecade, err = s.db.GetRatingByReleaseDecade(ctx, user.ID)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get rating by release decade: %w", err)
		}
		s.log.Debug("GetWatchedStats: rating by release decade fetched", "count", len(ratingByReleaseDecade), "duration", time.Since(t).String())
		return nil
	})

	// Favorite Directors by Rating
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching favorite directors by rating")
		t := time.Now()
		favoriteDirectorsByRating, err = s.db.GetFavoriteDirectorsByRating(ctx, user.ID, 0, 0)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get favorite directors by rating: %w", err)
		}
		s.log.Debug("GetWatchedStats: favorite directors by rating fetched", "count", len(favoriteDirectorsByRating), "duration", time.Since(t).String())
		return nil
	})

	// Favorite Actors by Rating
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching favorite actors by rating")
		t := time.Now()
		favoriteActorsByRating, err = s.db.GetFavoriteActorsByRating(ctx, user.ID, 0, 0)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get favorite actors by rating: %w", err)
		}
		s.log.Debug("GetWatchedStats: favorite actors by rating fetched", "count", len(favoriteActorsByRating), "duration", time.Since(t).String())
		return nil
	})

	// Rewatch Rating Drift
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching rewatch rating drift")
		t := time.Now()
		rewatchRatingDrift, err = s.db.GetRewatchRatingDrift(ctx, user.ID, minRewatchRatedWatches, limit)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get rewatch rating drift: %w", err)
		}
		s.log.Debug("GetWatchedStats: rewatch rating drift fetched", "count", len(rewatchRatingDrift), "duration", time.Since(t).String())
		return nil
	})

	// Date Range for Averages
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching date range")
		t := time.Now()
		dateRange, err = s.getDateRange(ctx)
		if err != nil {
			return err
		}
		s.log.Debug("GetWatchedStats: date range fetched", "duration", time.Since(t).String())
		return nil
	})

	// Watched Dates for streak calculations
	g.Go(func() error {
		s.log.Debug("GetWatchedStats: fetching watched dates")
		t := time.Now()
		watchedDates, err = s.db.GetWatchedDates(ctx, user.ID)
		if err != nil {
			return fmt.Errorf("GetWatchedStats: get watched dates: %w", err)
		}
		s.log.Debug("GetWatchedStats: watched dates fetched", "count", len(watchedDates), "duration", time.Since(t).String())
		return nil
	})

	if err := g.Wait(); err != nil {
		s.log.Error("GetWatchedStats: failed to fetch data concurrently", "error", err, "duration", time.Since(start).String())
		return nil, err
	}

	fetchDuration := time.Since(start)
	s.log.Debug("GetWatchedStats: all data fetched concurrently", "duration", fetchDuration.String())

	// Process Amalgamated Results
	stats.TotalWatched = totalStats.Count
	stats.TotalHoursWatched = totalStats.Hours
	stats.MostWatchedActors = allActors
	if rewatchStats != nil {
		stats.RewatchStats = *rewatchStats
	}
	stats.Ratings.Summary = s.finalizeRatingSummary(ratingSummary, stats.TotalWatched)
	stats.Ratings.Distribution = ratingDistribution
	stats.Ratings.MonthlyAverage = monthlyAverageRating
	stats.Ratings.TheaterVsHome = theaterVsHomeAverageRating
	stats.Ratings.HighestRatedMovies = highestRatedMovies
	stats.Ratings.ReleaseDecades = ratingByReleaseDecade
	stats.Ratings.FavoriteDirectors = finalizeRatedPeople(favoriteDirectorsByRating, directorWatchCounts, minFavoriteDirectorMovies, limit)
	stats.Ratings.FavoriteActors = finalizeRatedPeople(favoriteActorsByRating, actorWatchCounts, minFavoriteActorMovies, 0)
	actorRatings := ratedPeopleByID(favoriteActorsByRating)
	for i := range stats.MostWatchedActors {
		rating := actorRatings[stats.MostWatchedActors[i].ID]
		stats.MostWatchedActors[i].AverageRating = rating.AverageRating
		stats.MostWatchedActors[i].RatedMovieCount = rating.RatedMovieCount
	}
	directorRatings := ratedPeopleByID(favoriteDirectorsByRating)
	for i := range stats.TopDirectors {
		rating := directorRatings[stats.TopDirectors[i].ID]
		stats.TopDirectors[i].AverageRating = rating.AverageRating
		stats.TopDirectors[i].RatedMovieCount = rating.RatedMovieCount
	}
	stats.Ratings.RewatchDrift = rewatchRatingDrift
	if ratingVsTMDB != nil {
		stats.Ratings.VsTMDB = *ratingVsTMDB
	}

	// Split monthly stats
	stats.MonthlyLastYear = make([]models.PeriodCount, len(statsPerMonth))
	stats.MonthlyTheaterLastYear = make([]models.PeriodCount, len(statsPerMonth))
	stats.MonthlyHoursLastYear = make([]models.PeriodHours, len(statsPerMonth))
	for i, item := range statsPerMonth {
		stats.MonthlyLastYear[i] = models.PeriodCount{Period: item.Period, Count: item.Count}
		stats.MonthlyTheaterLastYear[i] = models.PeriodCount{Period: item.Period, Count: item.TheaterCount}
		stats.MonthlyHoursLastYear[i] = models.PeriodHours{Period: item.Period, Hours: item.Hours}
	}

	// Calculate Averages and Trends
	now := time.Now()
	stats.AvgPerDay, stats.AvgPerWeek, stats.AvgPerMonth = s.calculateAverages(stats.TotalWatched, dateRange, now)
	stats.AvgHoursPerDay, stats.AvgHoursPerWeek, stats.AvgHoursPerMonth = s.calculateHoursAverages(stats.TotalHoursWatched, dateRange, now)
	stats.LongestStreak = s.calculateStreakStats(watchedDates, now)

	stats.MonthlyHoursTrendDirection, stats.MonthlyHoursTrendValue = s.calculateMonthlyHoursTrend(stats.MonthlyHoursLastYear)
	stats.MonthlyMoviesTrendDirection, stats.MonthlyMoviesTrendValue = s.calculateMonthlyMoviesTrend(stats.MonthlyLastYear)

	totalDuration := time.Since(start)
	s.log.Info("GetWatchedStats: stats calculation completed", "totalWatched", stats.TotalWatched, "totalHours", stats.TotalHoursWatched, "fetchDuration", fetchDuration.String(), "processDuration", (totalDuration - fetchDuration).String(), "totalDuration", totalDuration.String())

	return stats, nil
}
