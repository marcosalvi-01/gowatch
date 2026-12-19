package images

import (
	"image"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/marcosalvi-01/gowatch/internal/models"
	"github.com/marcosalvi-01/gowatch/internal/services"
)

func WrappedCard(watched *services.WatchedService, images *services.TMDBImageService, loadIcon func() (image.Image, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "private, no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		year, err := strconv.Atoi(chi.URLParam(r, "year"))
		if err != nil || year < 1 || year > 9999 {
			http.Error(w, "Invalid Wrapped year", http.StatusBadRequest)
			return
		}
		theme := strings.TrimSuffix(chi.URLParam(r, "theme"), ".png")
		stats, err := watched.GetWrappedStats(r.Context(), year)
		if err != nil {
			log.Error("failed to retrieve Wrapped card stats", "year", year, "error", err)
			http.Error(w, "Failed to load Wrapped card", http.StatusInternalServerError)
			return
		}
		available := false
		for _, candidate := range models.WrappedCardThemes(stats) {
			if candidate.ID == theme {
				available = true
				break
			}
		}
		if !available {
			http.NotFound(w, r)
			return
		}
		icon, err := loadIcon()
		if err != nil {
			log.Error("failed to load Gowatch icon", "error", err)
			http.Error(w, "Failed to render Wrapped card", http.StatusInternalServerError)
			return
		}
		png, err := services.RenderWrappedCard(r.Context(), stats, theme, images, icon)
		if err != nil {
			log.Error("failed to render Wrapped card", "year", year, "theme", theme, "error", err)
			http.Error(w, "Failed to render Wrapped card", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "image/png")
		w.Header().Set("Content-Length", strconv.Itoa(len(png)))
		// #nosec G705 -- renderer returns encoded PNG bytes, served as image/png with nosniff.
		if _, err := w.Write(png); err != nil {
			log.Error("failed to write Wrapped card", "error", err)
		}
	}
}
