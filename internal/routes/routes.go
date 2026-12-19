// Package routes defines the HTTP routing configuration for the application.
// It sets up the Chi router, applies middleware to route groups, and
// registers all handler routes. This is where the complete routing
// structure of the application is defined and organized.
package routes

import (
	"github.com/marcosalvi-01/gowatch/db"
	"github.com/marcosalvi-01/gowatch/internal/handlers/api"
	"github.com/marcosalvi-01/gowatch/internal/handlers/htmx"
	"github.com/marcosalvi-01/gowatch/internal/handlers/images"
	"github.com/marcosalvi-01/gowatch/internal/handlers/pages"
	"github.com/marcosalvi-01/gowatch/internal/handlers/static"
	"github.com/marcosalvi-01/gowatch/internal/middleware"
	"github.com/marcosalvi-01/gowatch/internal/services"
	"github.com/marcosalvi-01/gowatch/logging"

	"github.com/go-chi/chi/v5"
)

var log = logging.Get("routes")

func NewRouter(
	db db.DB,
	movieService *services.MovieService,
	tmdbImageService *services.TMDBImageService,
	watchedService *services.WatchedService,
	listService *services.ListService,
	authService *services.AuthService,
	seerrService *services.SeerrService,
) chi.Router {
	log.Info("creating HTTP router")

	r := chi.NewRouter()

	log.Debug("applying global middleware")
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)

	homeService := services.NewHomeService(watchedService, listService)

	log.Debug("registering API routes")
	apiHandlers := api.NewHandlers(db, watchedService, listService)
	r.Route("/api/v1", func(r chi.Router) {
		r.Use(middleware.AuthMiddleware(*authService))
		r.Use(middleware.JSONMiddleware)
		apiHandlers.RegisterRoutes(r)
	})

	log.Debug("registering pages routes")
	r.Group(func(r chi.Router) {
		r.Use(middleware.AuthMiddleware(*authService))
		r.Get("/wrapped/{year}/cards/{theme}", images.WrappedCard(watchedService, tmdbImageService, static.GowatchIcon))
	})
	pagesHandlers := pages.NewHandlers(movieService, watchedService, listService, homeService, authService, seerrService)
	r.Route("/", func(r chi.Router) {
		r.Use(middleware.HTMLMiddleware)
		pagesHandlers.RegisterRoutes(r)
	})

	log.Debug("registering static routes")
	staticHandlers := static.NewHandlers()
	r.Get("/manifest.webmanifest", staticHandlers.Manifest)
	r.Head("/manifest.webmanifest", staticHandlers.Manifest)
	r.Route("/static", func(r chi.Router) {
		staticHandlers.RegisterRoutes(r)
	})

	log.Debug("registering image routes")
	imageHandlers := images.NewHandlers(tmdbImageService)
	r.Route("/images", func(r chi.Router) {
		imageHandlers.RegisterRoutes(r)
	})

	log.Debug("registering HTMX routes")
	htmxHandlers := htmx.NewHandlers(movieService, watchedService, listService, homeService, authService, seerrService)
	r.Route("/htmx", func(r chi.Router) {
		r.Use(middleware.AuthMiddleware(*authService))
		r.Use(middleware.HTMLMiddleware)
		htmxHandlers.RegisterRoutes(r)
	})

	log.Info("router configuration complete")

	// Set custom 404 handler
	r.NotFound(pagesHandlers.Error404Page)

	return r
}
