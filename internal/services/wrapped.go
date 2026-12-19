package services

import (
	"cmp"
	"context"
	"maps"
	"slices"
	"time"

	"github.com/marcosalvi-01/gowatch/internal/common"
	"github.com/marcosalvi-01/gowatch/internal/models"
	"golang.org/x/sync/errgroup"
)

func (s *WatchedService) GetWrappedStats(ctx context.Context, year int) (*models.WrappedStats, error) {
	return s.getWrappedStats(ctx, year, time.Now())
}

func (s *WatchedService) getWrappedStats(ctx context.Context, year int, now time.Time) (*models.WrappedStats, error) {
	user, err := common.GetUser(ctx)
	if err != nil {
		return nil, err
	}

	start := time.Date(year, time.January, 1, 0, 0, 0, 0, now.Location())
	end := time.Date(year+1, time.January, 1, 0, 0, 0, 0, now.Location())
	throughDate := end.AddDate(0, 0, -1)
	if year == now.Year() {
		throughDate = time.Date(year, now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
		end = throughDate.AddDate(0, 0, 1)
	}

	stats := &models.WrappedStats{Year: year, ThroughDate: throughDate}
	if year > now.Year() {
		return stats, nil
	}

	var watches []models.WrappedWatch
	var genres []models.GenreCount
	var actors []models.TopActor
	var directors []models.TopCrewMember
	var movieGenres map[int64][]models.Genre
	var moviePeople []models.WrappedMoviePerson
	g, ctx := errgroup.WithContext(ctx)
	g.Go(func() error {
		var err error
		movieGenres, err = s.db.GetWatchedMovieGenres(ctx, user.ID)
		return err
	})
	g.Go(func() error {
		var err error
		moviePeople, err = s.db.GetWrappedMoviePeople(ctx, user.ID, start, end)
		return err
	})
	g.Go(func() error {
		var err error
		watches, err = s.db.GetWrappedWatches(ctx, user.ID, start, end)
		return err
	})
	g.Go(func() error {
		var err error
		genres, err = s.db.GetWrappedGenres(ctx, user.ID, start, end)
		return err
	})
	g.Go(func() error {
		var err error
		actors, err = s.db.GetWrappedActors(ctx, user.ID, start, end)
		return err
	})
	g.Go(func() error {
		var err error
		directors, err = s.db.GetWrappedDirectors(ctx, user.ID, start, end)
		return err
	})
	if err := g.Wait(); err != nil {
		return nil, err
	}

	actorIDs := make(map[int64][]int64)
	directorIDs := make(map[int64][]int64)
	for _, person := range moviePeople {
		switch person.Role {
		case "actor":
			actorIDs[person.MovieID] = append(actorIDs[person.MovieID], person.PersonID)
		case "director":
			directorIDs[person.MovieID] = append(directorIDs[person.MovieID], person.PersonID)
		}
	}
	for i := range watches {
		watches[i].Genres = movieGenres[watches[i].MovieID]
		watches[i].ActorIDs = actorIDs[watches[i].MovieID]
		watches[i].DirectorIDs = directorIDs[watches[i].MovieID]
	}
	stats.Watches = watches
	stats.FavoriteActor, stats.FavoriteDirector = wrappedFavoritePeople(watches, actors, directors)
	stats.Genres = genres[:min(len(genres), 3)]
	stats.Actors = actors[:min(len(actors), 3)]
	stats.Directors = directors[:min(len(directors), 3)]
	s.summarizeWrappedWatches(stats, now)
	return stats, nil
}

func wrappedFavoritePeople(watches []models.WrappedWatch, actors []models.TopActor, directors []models.TopCrewMember) (*models.RatedPerson, *models.RatedPerson) {
	type movieRating struct {
		sum   float64
		count int64
		watch models.WrappedWatch
	}
	movies := make(map[int64]movieRating)
	for _, watch := range watches {
		if watch.Rating == nil {
			continue
		}
		movie := movies[watch.MovieID]
		movie.sum += *watch.Rating
		movie.count++
		movie.watch = watch
		movies[watch.MovieID] = movie
	}
	actorRatings := make(map[int64][]float64)
	directorRatings := make(map[int64][]float64)
	for _, id := range slices.Sorted(maps.Keys(movies)) {
		movie := movies[id]
		average := movie.sum / float64(movie.count)
		for _, personID := range movie.watch.ActorIDs {
			actorRatings[personID] = append(actorRatings[personID], average)
		}
		for _, personID := range movie.watch.DirectorIDs {
			directorRatings[personID] = append(directorRatings[personID], average)
		}
	}
	var candidates []models.RatedPerson
	for _, actor := range actors {
		candidates = append(candidates, models.RatedPerson{ID: actor.ID, Name: actor.Name, ProfilePath: actor.ProfilePath, Gender: actor.Gender, WatchCount: actor.WatchCount})
	}
	favoriteActor := wrappedHighestRatedPerson(candidates, actorRatings)
	candidates = nil
	for _, director := range directors {
		candidates = append(candidates, models.RatedPerson{ID: director.ID, Name: director.Name, ProfilePath: director.ProfilePath, WatchCount: director.WatchCount})
	}
	return favoriteActor, wrappedHighestRatedPerson(candidates, directorRatings)
}

func wrappedHighestRatedPerson(people []models.RatedPerson, ratings map[int64][]float64) *models.RatedPerson {
	var qualified []models.RatedPerson
	for _, person := range people {
		scores := ratings[person.ID]
		if len(scores) < models.MinimumRatedMoviesForRanking {
			continue
		}
		for _, score := range scores {
			person.AverageRating += score
		}
		person.AverageRating /= float64(len(scores))
		person.RatedMovieCount = int64(len(scores))
		qualified = append(qualified, person)
	}
	slices.SortFunc(qualified, func(a, b models.RatedPerson) int {
		return cmp.Or(cmp.Compare(b.AverageRating, a.AverageRating), cmp.Compare(b.RatedMovieCount, a.RatedMovieCount), cmp.Compare(a.Name, b.Name), cmp.Compare(a.ID, b.ID))
	})
	if len(qualified) == 0 {
		return nil
	}
	return &qualified[0]
}

func (s *WatchedService) summarizeWrappedWatches(stats *models.WrappedStats, now time.Time) {
	stats.TotalWatches = int64(len(stats.Watches))
	monthlyCounts := make([]int64, 12)
	dayCounts := make(map[string]int64)
	languageCounts := make(map[string]int64)
	decadeCounts := make(map[int]int64)
	var watchedDates []time.Time

	for _, watch := range stats.Watches {
		stats.TotalHours += float64(watch.RuntimeMinutes) / 60
		if watch.InTheaters {
			stats.TheaterWatches++
		} else {
			stats.HomeWatches++
		}
		if watch.PreviouslySeen {
			stats.RewatchCount++
		}
		watchedDates = append(watchedDates, watch.WatchedDate)
		monthlyCounts[watch.WatchedDate.Month()-1]++
		dateKey := watch.WatchedDate.Format("2006-01-02")
		dayCounts[dateKey]++
		if watch.OriginalLanguage != "" {
			languageCounts[watch.OriginalLanguage]++
		}
		if watch.ReleaseDate != nil {
			decade := watch.ReleaseDate.Year() / 10 * 10
			decadeCounts[decade]++
			if stats.OldestReleaseMovie == nil || watch.ReleaseDate.Before(*stats.OldestReleaseMovie.ReleaseDate) ||
				(watch.ReleaseDate.Equal(*stats.OldestReleaseMovie.ReleaseDate) && watch.Title < stats.OldestReleaseMovie.Title) {
				movie := watch
				stats.OldestReleaseMovie = &movie
			}
			if stats.NewestReleaseMovie == nil || watch.ReleaseDate.After(*stats.NewestReleaseMovie.ReleaseDate) ||
				(watch.ReleaseDate.Equal(*stats.NewestReleaseMovie.ReleaseDate) && watch.Title < stats.NewestReleaseMovie.Title) {
				movie := watch
				stats.NewestReleaseMovie = &movie
			}
		}
	}

	for i, count := range monthlyCounts {
		month := time.Month(i + 1)
		stats.MonthlyWatches = append(stats.MonthlyWatches, models.PeriodCount{
			Period: month.String(),
			Count:  count,
		})
		if count > stats.PeakMonth.Count {
			stats.PeakMonth = stats.MonthlyWatches[i]
		}
	}
	for _, day := range slices.Sorted(maps.Keys(dayCounts)) {
		count := dayCounts[day]
		if stats.PeakDay == nil || count > stats.PeakDay.Count {
			parsed, _ := time.Parse("2006-01-02", day)
			stats.PeakDay = &models.MostWatchedDay{Date: parsed, Count: count}
		}
	}
	stats.LongestStreak = s.calculateStreakStats(watchedDates, now)
	stats.LanguageCount = len(languageCounts)
	for language, count := range languageCounts {
		stats.TopLanguages = append(stats.TopLanguages, models.LanguageCount{Language: language, WatchCount: count})
	}
	slices.SortFunc(stats.TopLanguages, func(a, b models.LanguageCount) int {
		return cmp.Or(cmp.Compare(b.WatchCount, a.WatchCount), cmp.Compare(a.Language, b.Language))
	})
	stats.TopLanguages = stats.TopLanguages[:min(len(stats.TopLanguages), 3)]

	for _, decade := range slices.Sorted(maps.Keys(decadeCounts)) {
		if decadeCounts[decade] > decadeCounts[stats.TopReleaseDecade] || stats.TopReleaseDecade == 0 {
			stats.TopReleaseDecade = decade
		}
	}

	summarizeWrappedMovies(stats)
}

func summarizeWrappedMovies(stats *models.WrappedStats) {
	rewatchedMovies := make(map[int64]int64)
	movieRatings := make(map[int64][]float64)
	movies := make(map[int64]models.TopMovie)
	tmdbRatings := make(map[int64]float64)
	for _, watch := range stats.Watches {
		movies[watch.MovieID] = models.TopMovie{
			ID:         watch.MovieID,
			Title:      watch.Title,
			PosterPath: watch.PosterPath,
			WatchCount: movies[watch.MovieID].WatchCount + 1,
		}
		if watch.PreviouslySeen {
			rewatchedMovies[watch.MovieID]++
		}
		if watch.Rating != nil {
			movieRatings[watch.MovieID] = append(movieRatings[watch.MovieID], *watch.Rating)
		}
		if watch.TMDBVoteCount >= minTMDBVoteCount {
			tmdbRatings[watch.MovieID] = watch.TMDBRating
		}
	}
	stats.UniqueMovies = int64(len(movies))

	var ratedMovies []models.RatedMovie
	var gapMovies []models.MovieRatingComparison
	for movieID, ratings := range movieRatings {
		movie := movies[movieID]
		var total float64
		for _, rating := range ratings {
			total += rating
		}
		average := total / float64(len(ratings))
		ratedMovies = append(ratedMovies, models.RatedMovie{
			ID:              movie.ID,
			Title:           movie.Title,
			PosterPath:      movie.PosterPath,
			AverageRating:   average,
			RatedWatchCount: int64(len(ratings)),
			WatchCount:      movie.WatchCount,
		})

		if tmdbRating, ok := tmdbRatings[movieID]; ok {
			tmdbScore := tmdbRating * 2
			gapMovies = append(gapMovies, models.MovieRatingComparison{
				ID:            movieID,
				Title:         movie.Title,
				PosterPath:    movie.PosterPath,
				AverageRating: average,
				TMDBScore:     &tmdbScore,
			})
		}
	}
	slices.SortFunc(ratedMovies, func(a, b models.RatedMovie) int {
		return cmp.Or(
			cmp.Compare(b.AverageRating, a.AverageRating),
			cmp.Compare(b.RatedWatchCount, a.RatedWatchCount),
			cmp.Compare(a.Title, b.Title),
			cmp.Compare(a.ID, b.ID),
		)
	})
	stats.HighestRated = ratedMovies[:min(len(ratedMovies), 5)]
	slices.SortFunc(gapMovies, func(a, b models.MovieRatingComparison) int {
		gapA := a.AverageRating - *a.TMDBScore/2
		gapB := b.AverageRating - *b.TMDBScore/2
		return cmp.Or(cmp.Compare(gapB, gapA), cmp.Compare(a.Title, b.Title), cmp.Compare(a.ID, b.ID))
	})
	for _, movie := range gapMovies {
		difference := movie.AverageRating - *movie.TMDBScore/2
		if difference > 0 && stats.MostAboveTMDB == nil {
			stats.MostAboveTMDB = &movie
		}
		if difference < 0 && (stats.MostBelowTMDB == nil ||
			difference < stats.MostBelowTMDB.AverageRating-*stats.MostBelowTMDB.TMDBScore/2) {
			stats.MostBelowTMDB = &movie
		}
	}

	var repeated []models.TopMovie
	for movieID := range rewatchedMovies {
		repeated = append(repeated, movies[movieID])
	}
	slices.SortFunc(repeated, func(a, b models.TopMovie) int {
		return cmp.Or(cmp.Compare(rewatchedMovies[b.ID], rewatchedMovies[a.ID]), cmp.Compare(a.Title, b.Title), cmp.Compare(a.ID, b.ID))
	})
	if len(repeated) > 0 && (len(repeated) == 1 || rewatchedMovies[repeated[0].ID] > rewatchedMovies[repeated[1].ID]) {
		stats.MostRewatchedMovie = &repeated[0]
	}
}
