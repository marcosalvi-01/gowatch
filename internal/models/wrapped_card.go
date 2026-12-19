package models

const (
	WrappedCardYear     = "year"
	WrappedCardMovies   = "movies"
	WrappedCardPeople   = "people"
	WrappedCardOpinions = "opinions"
	WrappedCardHabits   = "habits"
)

type WrappedCardTheme struct {
	ID    string
	Title string
}

func WrappedCardThemes(stats *WrappedStats) []WrappedCardTheme {
	if stats == nil || stats.TotalWatches == 0 {
		return nil
	}
	themes := []WrappedCardTheme{{ID: WrappedCardYear, Title: "My year in movies"}}
	if len(stats.HighestRated) > 0 {
		themes = append(themes, WrappedCardTheme{ID: WrappedCardMovies, Title: "My highest-rated movies"})
	}
	if stats.HasRelevantActor() || stats.HasRelevantDirector() {
		themes = append(themes, WrappedCardTheme{ID: WrappedCardPeople, Title: "My people"})
	}
	if stats.MostAboveTMDB != nil || stats.MostBelowTMDB != nil {
		themes = append(themes, WrappedCardTheme{ID: WrappedCardOpinions, Title: "My unpopular opinions"})
	}
	if stats.TotalWatches >= 2 {
		themes = append(themes, WrappedCardTheme{ID: WrappedCardHabits, Title: "My movie habits"})
	}
	return themes
}
