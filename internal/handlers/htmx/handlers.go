// Package htmx contains HTTP handlers for HTMX-based dynamic interactions, such as updating UI elements without full page reloads.
package htmx

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/marcosalvi-01/gowatch/internal/common"
	"github.com/marcosalvi-01/gowatch/internal/models"
	"github.com/marcosalvi-01/gowatch/internal/services"
	"github.com/marcosalvi-01/gowatch/internal/ui/components/addtolistdialog"
	"github.com/marcosalvi-01/gowatch/internal/ui/components/addtowatched"
	"github.com/marcosalvi-01/gowatch/internal/ui/components/listgrid"
	"github.com/marcosalvi-01/gowatch/internal/ui/components/liststats"
	"github.com/marcosalvi-01/gowatch/internal/ui/components/moviecard"
	"github.com/marcosalvi-01/gowatch/internal/ui/components/oobwrapper"
	"github.com/marcosalvi-01/gowatch/internal/ui/components/sidebar"
	"github.com/marcosalvi-01/gowatch/internal/ui/pages"
	"github.com/marcosalvi-01/gowatch/internal/utils"
	"github.com/marcosalvi-01/gowatch/logging"

	"github.com/a-h/templ"
	"github.com/go-chi/chi/v5"
)

var log = logging.Get("htmx handlers")

const (
	sidebarStateCookieName        = "sidebar_state"
	sidebarSelectedPathCookieName = "sidebar_selected_path"
	sidebarListsOpenCookieName    = "sidebar_lists_open"
	sidebarStateExpandedValue     = "false"
	sidebarPageHome               = "home"
	sidebarPageWatchlist          = "watchlist"
	seerrStateUnavailable         = "unavailable"
)

type watchedFormData struct {
	date       time.Time
	inTheaters bool
	rating     *float64
}

type Handlers struct {
	movieService   *services.MovieService
	watchedService *services.WatchedService
	listService    *services.ListService
	homeService    *services.HomeService
	authService    *services.AuthService
	seerrService   *services.SeerrService
}

func NewHandlers(movieService *services.MovieService, watchedService *services.WatchedService, listService *services.ListService, homeService *services.HomeService, authService *services.AuthService, seerrService *services.SeerrService) *Handlers {
	if movieService == nil {
		panic("movie service is required")
	}
	if watchedService == nil {
		panic("watched service is required")
	}
	if listService == nil {
		panic("list service is required")
	}
	if homeService == nil {
		panic("home service is required")
	}
	if authService == nil {
		panic("auth service is required")
	}
	if seerrService == nil {
		panic("Seerr service is required")
	}

	return &Handlers{
		movieService:   movieService,
		watchedService: watchedService,
		listService:    listService,
		homeService:    homeService,
		authService:    authService,
		seerrService:   seerrService,
	}
}

func (h *Handlers) RegisterRoutes(r chi.Router) {
	r.Post("/movies/watched", h.AddWatchedMovie)
	r.Patch("/movies/watched/{id}", h.UpdateWatchedMovie)
	r.Delete("/movies/watched/{id}", h.DeleteWatchedMovie)
	r.Post("/import", h.ImportData)
	r.Post("/lists", h.CreateList)
	r.Delete("/lists", h.DeleteList)

	r.Post("/lists/items", h.AddMovieToList)
	r.Delete("/lists/items", h.DeleteMovieFromList)
	r.Patch("/lists/{id}/display-sort", h.UpdateListDisplaySort)
	r.Patch("/lists/{id}", h.UpdateListDetails)
	r.Patch("/lists/{id}/items/order", h.ReorderListMovie)

	r.Post("/watchlist/add", h.AddToWatchlist)
	r.Get("/watchlist/{id}", h.RenderAddToWatchlistButton)
	r.Get("/movies/{id}/recommendations", h.RenderMovieRecommendations)
	r.Get("/movies/{id}/similar", h.RenderSimilarMovies)
	r.Get("/movies/{id}/ratings", h.RenderMovieRatings)
	r.Get("/movies/{id}/seerr-availability", h.RenderSeerrAvailability)
	r.Get("/movies/{id}/seerr-state", h.RenderSeerrMovieAction)
	r.Post("/movies/{id}/seerr-request", h.RequestSeerrMovie)

	r.Get("/sidebar", h.GetSidebar)
	r.Get("/lists/add-movie-dialog", h.RenderAddToListDialogContent)
	r.Get("/lists/home-lists", h.HomeLists)
	r.Get("/lists/{id}/movie-grid", h.ListMovieGrid)
	r.Get("/lists/{id}/stats", h.ListStats)
}

func (h *Handlers) RenderMovieRatings(w http.ResponseWriter, r *http.Request) {
	movieID, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || movieID <= 0 {
		http.Error(w, "Invalid movie ID", http.StatusBadRequest)
		return
	}

	ratings, err := h.movieService.GetMovieRatings(r.Context(), movieID)
	failed := err != nil
	if failed {
		log.Warn("failed to load external movie ratings", "movieID", movieID, "error", err)
	}
	if err := pages.MovieExternalRatings(ratings, failed).Render(r.Context(), w); err != nil {
		log.Error("failed to render external movie ratings", "movieID", movieID, "error", err)
		http.Error(w, "Failed to render movie ratings", http.StatusInternalServerError)
	}
}

func (h *Handlers) RenderSeerrAvailability(w http.ResponseWriter, r *http.Request) {
	movieID, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || movieID <= 0 {
		http.Error(w, "Invalid movie ID", http.StatusBadRequest)
		return
	}

	state, err := h.seerrService.MovieState(r.Context(), movieID)
	if err != nil {
		log.Warn("failed to check Seerr movie availability", "movieID", movieID, "error", err)
		return
	}
	if state != services.SeerrMovieAvailable {
		return
	}

	if err := moviecard.SeerrAvailabilityMarker().Render(r.Context(), w); err != nil {
		log.Error("failed to render Seerr availability marker", "movieID", movieID, "error", err)
		http.Error(w, "Failed to render Seerr availability marker", http.StatusInternalServerError)
	}
}

func (h *Handlers) RenderMovieRecommendations(w http.ResponseWriter, r *http.Request) {
	h.renderRelatedMovies(w, r, "movie-recommendations", "Recommended Movies", "Failed to load recommendations.", h.movieService.GetMovieRecommendations)
}

func (h *Handlers) RenderSimilarMovies(w http.ResponseWriter, r *http.Request) {
	h.renderRelatedMovies(w, r, "movie-similar", "Similar Movies", "Failed to load similar movies.", h.movieService.GetSimilarMovies)
}

func (h *Handlers) renderRelatedMovies(
	w http.ResponseWriter,
	r *http.Request,
	sectionID string,
	title string,
	errorMessage string,
	fetch func(context.Context, int64) ([]models.SearchResult, error),
) {
	movieID, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || movieID <= 0 {
		http.Error(w, "Invalid movie ID", http.StatusBadRequest)
		return
	}

	movies, err := fetch(r.Context(), movieID)
	failed := err != nil
	if failed {
		log.Warn("failed to load related movies", "movieID", movieID, "title", title, "error", err)
	}

	if err := pages.MovieRelatedSection(sectionID, title, errorMessage, movies, failed).Render(r.Context(), w); err != nil {
		log.Error("failed to render related movies", "movieID", movieID, "title", title, "error", err)
		http.Error(w, "Failed to render related movies", http.StatusInternalServerError)
	}
}

func (h *Handlers) RenderAddToListDialogContent(w http.ResponseWriter, r *http.Request) {
	lists, err := h.listService.GetAllLists(r.Context())
	if err != nil {
		log.Error("failed to get all lists for dialog", "error", err)
		RenderErrorToast(w, r, "Failed to Load Lists", "An unexpected error occurred while fetching your lists.", 0)
		return
	}

	if err := addtolistdialog.AddToListDialog(lists).Render(r.Context(), w); err != nil {
		log.Error("failed to render add to list dialog", "error", err)
		http.Error(w, "Failed to render dialog", http.StatusInternalServerError)
		return
	}
}

func (h *Handlers) GetSidebar(w http.ResponseWriter, r *http.Request) {
	currentURL := r.Header.Get("HX-Current-URL")
	if currentURL == "" {
		http.Error(w, "HX-Current-URL not set", http.StatusBadRequest)
		return
	}

	selectedPath := ""
	selectedPathCookie, err := r.Cookie(sidebarSelectedPathCookieName)
	if err == nil {
		selectedPath = selectedPathCookie.Value
	}

	currentPage := resolveSidebarCurrentPage(currentURL, selectedPath)

	listsOpenCookieValue := ""
	listsOpenCookie, err := r.Cookie(sidebarListsOpenCookieName)
	if err == nil {
		listsOpenCookieValue = listsOpenCookie.Value
	}

	listsOpen := resolveSidebarListsOpen(currentPage, listsOpenCookieValue)

	ctx := r.Context()

	collapsed := false
	stateCookie, err := r.Cookie(sidebarStateCookieName)
	if err == nil {
		collapsed = stateCookie.Value == sidebarStateExpandedValue
	}

	count, err := h.watchedService.GetWatchedCount(ctx)
	if err != nil {
		log.Error("failed to get watched count for sidebar", "error", err)
		RenderErrorToast(w, r, "Sidebar Error", "Could not load watched count.", 0)
		return
	}

	user, err := common.GetUser(ctx)
	if err != nil {
		log.Error("user not found in context", "error", err)
		http.Error(w, "User not authenticated", http.StatusUnauthorized)
		return
	}

	lists, err := h.listService.GetAllLists(ctx)
	if err != nil {
		log.Error("failed to get all lists for sidebar", "userID", user.ID, "error", err)
		RenderErrorToast(w, r, "Sidebar Error", "Could not load lists.", 0)
		return
	}

	log.Debug("retrieved lists for sidebar", "userID", user.ID, "listCount", len(lists))

	watchlist, err := h.listService.GetWatchlist(ctx)
	if err != nil {
		log.Warn("failed to get watchlist for sidebar", "userID", user.ID, "error", err)
		RenderErrorToast(w, r, "Sidebar Error", "Could not load watchlist.", 0)
	}

	err = sidebar.Sidebar(sidebar.Props{
		CurrentPage:  currentPage,
		Collapsed:    collapsed,
		ListsOpen:    listsOpen,
		WatchedCount: count,
		WrappedYear:  common.WrappedYear(time.Now()),
		Lists:        lists,
		Watchlist:    watchlist,
		User:         user,
	}).Render(ctx, w)
	if err != nil {
		log.Error("failed to render sidebar", "error", err)
		http.Error(w, "Failed to render sidebar", http.StatusInternalServerError)
		return
	}

	log.Debug(
		"rendered sidebar",
		"currentPage", currentPage,
		"listsOpen", listsOpen,
	)
}

func (h *Handlers) AddWatchedMovie(w http.ResponseWriter, r *http.Request) {
	movieIDParam := r.FormValue("movie_id")
	movieID, err := strconv.ParseInt(movieIDParam, 10, 64)
	if err != nil {
		log.Error("invalid movie ID parameter", "movieID", movieIDParam, "error", err)
		RenderErrorToast(w, r, "Invalid Movie ID", "The movie ID provided is not valid. Please try again.", 4000)
		return
	}

	formData, ok := parseWatchedForm(w, r)
	if !ok {
		return
	}

	log.Debug("adding watched movie", "movieID", movieID, "watchedDate", formData.date, "theater", formData.inTheaters, "rating", formData.rating)

	err = h.watchedService.AddWatched(r.Context(), movieID, formData.date, formData.inTheaters, formData.rating)
	if err != nil {
		log.Error("failed to add new watched movie", "movieID", movieID, "watchedDate", formData.date, "theater", formData.inTheaters, "error", err)
		RenderErrorToast(w, r, "Unexpected error", "An unexpected error occurred, please try again", 0)
		return
	}

	log.Info("successfully added watched movie", "movieID", movieID, "rating", formData.rating)

	successMessage := fmt.Sprintf("Movie marked as watched on %s", formData.date.Format("Jan 2, 2006"))
	if formData.rating != nil {
		successMessage += fmt.Sprintf(" with rating %.1f/5", *formData.rating)
	}

	w.Header().Add("HX-Trigger", "refreshSidebar")
	if err := h.renderMovieActivityOOB(w, r.Context(), movieID); err != nil {
		log.Error("failed to render updated movie activity", "movieID", movieID, "error", err)
		RenderErrorToast(w, r, "Unexpected Error", "An unexpected error occurred while refreshing the movie activity.", 0)
		return
	}

	RenderSuccessToast(w, r, "Movie Added Successfully", successMessage, 0)
}

func (h *Handlers) UpdateWatchedMovie(w http.ResponseWriter, r *http.Request) {
	watchedID, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		log.Error("invalid watched entry ID", "watchedID", chi.URLParam(r, "id"), "error", err)
		RenderErrorToast(w, r, "Invalid Entry", "The watched entry you are trying to edit is not valid.", 4000)
		return
	}

	formData, ok := parseWatchedForm(w, r)
	if !ok {
		return
	}

	log.Debug("updating watched movie", "watchedID", watchedID, "watchedDate", formData.date, "theater", formData.inTheaters, "rating", formData.rating)

	movieID, err := h.watchedService.UpdateWatchedEntry(r.Context(), watchedID, formData.date, formData.inTheaters, formData.rating)
	if err != nil {
		switch {
		case errors.Is(err, services.ErrWatchedEntryConflict):
			RenderWarningToast(w, r, "Duplicate Watch Date", "You already have a watched entry for this movie on that date.", 4000)
		case errors.Is(err, services.ErrWatchedEntryNotFound):
			RenderWarningToast(w, r, "Entry Not Found", "That watched entry could not be found.", 4000)
		default:
			log.Error("failed to update watched movie", "watchedID", watchedID, "error", err)
			RenderErrorToast(w, r, "Unexpected Error", "An unexpected error occurred while updating the watched entry.", 0)
		}
		return
	}

	if err := h.renderMovieActivityOOB(w, r.Context(), movieID); err != nil {
		log.Error("failed to render updated movie activity", "movieID", movieID, "error", err)
		RenderErrorToast(w, r, "Unexpected Error", "An unexpected error occurred while refreshing the movie activity.", 0)
		return
	}

	successMessage := fmt.Sprintf("Watched entry updated for %s", formData.date.Format("Jan 2, 2006"))
	if formData.rating != nil {
		successMessage += fmt.Sprintf(" with rating %.1f/5", *formData.rating)
	}

	RenderSuccessToast(w, r, "Entry Updated", successMessage, 0)
}

func (h *Handlers) DeleteWatchedMovie(w http.ResponseWriter, r *http.Request) {
	watchedID, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		log.Error("invalid watched entry ID", "watchedID", chi.URLParam(r, "id"), "error", err)
		RenderErrorToast(w, r, "Invalid Entry", "The watched entry you are trying to remove is not valid.", 4000)
		return
	}

	log.Debug("deleting watched movie", "watchedID", watchedID)

	movieID, err := h.watchedService.DeleteWatchedEntry(r.Context(), watchedID)
	if err != nil {
		switch {
		case errors.Is(err, services.ErrWatchedEntryNotFound):
			RenderWarningToast(w, r, "Entry Not Found", "That watched entry could not be found.", 4000)
		default:
			log.Error("failed to delete watched movie", "watchedID", watchedID, "error", err)
			RenderErrorToast(w, r, "Unexpected Error", "An unexpected error occurred while removing the watched entry.", 0)
		}
		return
	}

	w.Header().Add("HX-Trigger", "refreshSidebar")
	if err := h.renderMovieActivityOOB(w, r.Context(), movieID); err != nil {
		log.Error("failed to render updated movie activity", "movieID", movieID, "error", err)
		RenderErrorToast(w, r, "Unexpected Error", "An unexpected error occurred while refreshing the movie activity.", 0)
		return
	}

	RenderSuccessToast(w, r, "Entry Removed", "The watched entry has been removed.", 0)
}

func parseWatchedForm(w http.ResponseWriter, r *http.Request) (watchedFormData, bool) {
	watchedDateParam := r.FormValue("watched_date")
	if watchedDateParam == "" {
		log.Error("missing watched_date parameter")
		RenderErrorToast(w, r, "Missing Date", "Please select the date when you watched the movie.", 4000)
		return watchedFormData{}, false
	}

	watchedDate, err := time.Parse("2006-01-02", watchedDateParam)
	if err != nil {
		log.Error("invalid watched_date parameter", "watchedDate", watchedDateParam, "error", err)
		RenderErrorToast(w, r, "Invalid Date Format", "The date format is invalid. Please select a valid date.", 4000)
		return watchedFormData{}, false
	}

	if watchedDate.After(time.Now()) {
		log.Error("watched date is in the future", "watchedDate", watchedDate)
		RenderErrorToast(w, r, "Future Date Not Allowed", "You cannot mark a movie as watched for a future date.", 4000)
		return watchedFormData{}, false
	}

	ratingParam := r.FormValue("rating")
	var rating *float64
	if ratingParam != "" {
		parsedRating, err := strconv.ParseFloat(ratingParam, 64)
		if err != nil {
			log.Error("invalid rating parameter", "rating", ratingParam, "error", err)
			RenderErrorToast(w, r, "Invalid Rating", "The rating provided is not a valid number.", 4000)
			return watchedFormData{}, false
		}
		if parsedRating < 0 || parsedRating > 5 {
			log.Error("rating out of range", "rating", parsedRating)
			RenderErrorToast(w, r, "Invalid Rating", "Rating must be between 0 and 5.", 4000)
			return watchedFormData{}, false
		}
		if parsedRating != 0 {
			rating = &parsedRating
		}
	}

	return watchedFormData{
		date:       watchedDate,
		inTheaters: r.FormValue("watched_at_theater") != "",
		rating:     rating,
	}, true
}

func (h *Handlers) renderMovieActivityOOB(w http.ResponseWriter, ctx context.Context, movieID int64) error {
	records, err := h.watchedService.GetWatchedMovieRecordsByID(ctx, movieID)
	if err != nil {
		return fmt.Errorf("get watched movie records: %w", err)
	}

	var activityBuf bytes.Buffer
	if err := pages.MovieActivity(records.Records).Render(ctx, &activityBuf); err != nil {
		return fmt.Errorf("render movie activity: %w", err)
	}

	oobCtx := templ.WithChildren(ctx, templ.Raw(activityBuf.String()))
	if err := oobwrapper.OOBWrapper("outerHTML:#movie-activity-section").Render(oobCtx, w); err != nil {
		return fmt.Errorf("render movie activity oob wrapper: %w", err)
	}

	return nil
}

func (h *Handlers) CreateList(w http.ResponseWriter, r *http.Request) {
	title := r.FormValue("title")
	description := r.FormValue("description")

	sanitizedTitle, err := utils.TrimAndValidateString(title, 100)
	if err != nil {
		log.Error("invalid list title", "title", title, "error", err)
		RenderErrorToast(w, r, "Invalid Title", "Please provide a valid title for your list.", 4000)
		return
	}

	sanitizedDescription, err := utils.TrimAndValidateString(description, 500)
	var descPtr *string
	if err == nil && sanitizedDescription != "" {
		descPtr = &sanitizedDescription
	}

	log.Debug("creating new list", "title", sanitizedTitle, "descriptionLength", len(sanitizedDescription))

	_, err = h.listService.CreateList(r.Context(), sanitizedTitle, descPtr, false)
	if err != nil {
		log.Error("failed to create list", "title", sanitizedTitle, "description", sanitizedDescription, "error", err)
		RenderErrorToast(w, r, "Unexpected Error", "An unexpected error occurred, please try again.", 0)
		return
	}

	log.Info("successfully created list", "title", sanitizedTitle)

	w.Header().Add("HX-Trigger", "refreshLists, refreshSidebar")
	RenderSuccessToast(w, r, "List Created Successfully", fmt.Sprintf("List \"%s\" has been created.", sanitizedTitle), 0)
}

func (h *Handlers) AddMovieToList(w http.ResponseWriter, r *http.Request) {
	listIDStr := r.FormValue("selected_list")
	movieIDStr := r.FormValue("movie_id")
	note := r.FormValue("note")

	sanitizedNote, err := utils.TrimAndValidateString(note, 500)
	if err != nil {
		sanitizedNote = ""
	}

	log.Debug("adding movie to list", "listID", listIDStr, "movieID", movieIDStr, "note", sanitizedNote)

	listID, err := strconv.ParseInt(listIDStr, 10, 64)
	if err != nil {
		log.Error("invalid list ID", "listID", listIDStr, "error", err)
		RenderErrorToast(w, r, "Invalid List", "Please select a valid list", 0)
		return
	}

	movieID, err := strconv.ParseInt(movieIDStr, 10, 64)
	if err != nil {
		log.Error("invalid movie ID", "movieID", movieIDStr, "error", err)
		RenderErrorToast(w, r, "Invalid Movie", "Movie not found", 0)
		return
	}

	var notePtr *string
	if sanitizedNote != "" {
		notePtr = &sanitizedNote
	}

	err = h.listService.AddMovieToList(r.Context(), listID, movieID, notePtr)
	if err != nil {
		log.Error("failed to add movie to list", "listID", listID, "movieID", movieID, "error", err)

		if strings.Contains(err.Error(), "UNIQUE constraint failed") {
			RenderWarningToast(w, r, "Movie Already in List", "This movie is already in this list", 4000)
			return
		}

		RenderErrorToast(w, r, "Failed to Add Movie", "An unexpected error occurred while adding the movie to your list", 0)
		return
	}

	log.Info("successfully added movie to list", "listID", listID, "movieID", movieID)

	RenderSuccessToast(w, r, "Added to List", "Movie has been added to the list", 0)
}

func (h *Handlers) DeleteList(w http.ResponseWriter, r *http.Request) {
	listIDstr := r.FormValue("list_id")
	id, err := strconv.ParseInt(listIDstr, 10, 64)
	if err != nil {
		log.Error("failed to parse list id to int", "listID", listIDstr, "error", err)
		RenderErrorToast(w, r, "Unexpected error", "An unexpected error occurred, please try again", 0)
		return
	}

	log.Debug("deleting list", "listID", id)

	err = h.listService.DeleteList(r.Context(), id)
	if err != nil {
		log.Error("failed to delete list from db", "listID", id, "error", err)
		RenderErrorToast(w, r, "Unexpected error", "An unexpected error occurred, please try again", 0)
		return
	}

	log.Info("successfully deleted list", "listID", id)

	// Fetch home data
	ctx := r.Context()

	homeData, err := h.homeService.GetHomeData(ctx)
	if err != nil {
		log.Error("failed to retrieve home data", "error", err)
		RenderErrorToast(w, r, "Unexpected error", "An unexpected error occurred, please try again", 0)
		return
	}

	// add the headers before rendering the components
	w.Header().Set("HX-Push-Url", "/home")
	w.Header().Add("HX-Trigger", "refreshSidebar")

	user, err := common.GetUser(ctx)
	if err != nil {
		log.Error("failed to retrieve user from context", "error", err)
		RenderErrorToast(w, r, "Unexpected error", "An unexpected error occurred, please try again", 0)
		return
	}

	var buf bytes.Buffer
	err = templ.RenderFragments(r.Context(), &buf, pages.Home(user.Name, *homeData), "content")
	if err != nil {
		log.Error("failed to render home fragment", "error", err)
		RenderErrorToast(w, r, "Unexpected error", "An unexpected error occurred, please try again", 0)
		return
	}

	oobCtx := templ.WithChildren(r.Context(), templ.Raw(buf.String()))
	if err := oobwrapper.OOBWrapper("innerHTML:#main-content").Render(oobCtx, w); err != nil {
		log.Error("failed to render OOB wrapper", "error", err)
		RenderErrorToast(w, r, "Unexpected error", "An unexpected error occurred, please try again", 0)
		return
	}

	RenderSuccessToast(w, r, "List Deleted Successfully", "The list has been deleted.", 2000)
}

func (h *Handlers) AddToWatchlist(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	movieIDStr := r.FormValue("movie_id")
	movieID, err := strconv.ParseInt(movieIDStr, 10, 64)
	if err != nil {
		log.Error("invalid movie ID for watchlist", "movieID", movieIDStr, "error", err)
		RenderErrorToast(w, r, "Invalid Request", "Invalid movie ID.", 3000)
		return
	}

	watchlist, err := h.listService.GetWatchlist(ctx)
	if err != nil {
		log.Error("failed to get watchlist", "error", err)
		RenderErrorToast(w, r, "Watchlist Error", "Could not access your watchlist.", 3000)
		return
	}

	err = h.listService.AddMovieToList(ctx, watchlist.ID, movieID, nil)
	if err != nil {
		log.Error("failed to add movie to watchlist", "movieID", movieID, "error", err)
		// Check if it's a duplicate
		if strings.Contains(err.Error(), "duplicate") || strings.Contains(err.Error(), "UNIQUE constraint") {
			RenderErrorToast(w, r, "Already in Watchlist", "This movie is already in your watchlist.", 3000)
		} else {
			RenderErrorToast(w, r, "Failed to Add", "Could not add movie to watchlist.", 3000)
		}
		return
	}

	log.Info("successfully added movie to watchlist", "movieID", movieID)
	w.Header().Add("HX-Trigger", "refreshSidebar, refreshWatchlist")
	RenderSuccessToast(w, r, "Added to Watchlist", "Movie added to your watchlist.", 2000)
}

func (h *Handlers) RequestSeerrMovie(w http.ResponseWriter, r *http.Request) {
	movieID, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || movieID <= 0 {
		RenderErrorToast(w, r, "Invalid request", "Invalid movie ID.", 0)
		return
	}

	result, err := h.seerrService.RequestMovie(r.Context(), movieID)
	if err != nil {
		w.Header().Set("HX-Trigger", "refreshSeerrMovieState")
		log.Warn("Seerr movie request failed", "movieID", movieID, "error", err)
		switch {
		case errors.Is(err, services.ErrSeerrNotAllowed):
			RenderErrorToast(w, r, "Sign in required", "Sign in to request movies through Seerr.", 0)
		case errors.Is(err, services.ErrSeerrNotConfigured):
			RenderErrorToast(w, r, "Seerr unavailable", "The Seerr integration is not configured.", 0)
		case errors.Is(err, services.ErrSeerrUnauthorized):
			RenderErrorToast(w, r, "Seerr authentication failed", "Ask an admin to check the Seerr API key.", 0)
		case errors.Is(err, services.ErrSeerrForbidden):
			RenderErrorToast(w, r, "Seerr permission denied", "The configured Seerr identity cannot request movies.", 0)
		case errors.Is(err, services.ErrSeerrRejected):
			RenderErrorToast(w, r, "Request rejected", "Seerr rejected this movie request.", 0)
		case errors.Is(err, services.ErrSeerrUnavailable):
			RenderErrorToast(w, r, "Seerr status not confirmed", "The movie action is refreshing. Check its status before retrying.", 0)
		default:
			RenderErrorToast(w, r, "Request failed", "Could not submit this movie request.", 0)
		}
		return
	}

	w.Header().Set("HX-Trigger", "refreshSeerrMovieState")
	if !result.Submitted {
		description := "Seerr already has an active request for this movie."
		if result.State == services.SeerrMovieAvailable {
			description = "This movie is already available in Seerr."
		}
		RenderInfoToast(w, r, "No new request sent", description, 0)
		return
	}

	title := "Movie request sent to Seerr"
	description := "Seerr accepted the movie request."
	if result.Retried {
		title = "Movie request retried in Seerr"
		description = "Seerr accepted the failed request retry."
	}
	if result.Status != nil {
		submission := "Movie request submitted"
		if result.Retried {
			submission = "Retry submitted"
		}
		switch *result.Status {
		case 1:
			description = submission + "; pending Seerr approval."
		case 2:
			description = submission + " and approved by Seerr."
		case 3:
			description = "Seerr reported the movie request as declined."
		case 4:
			description = "Seerr reported the movie request as failed."
			if result.Retried {
				description = "Seerr retry submitted; status may take a moment to update."
			}
		}
	}
	RenderSuccessToast(w, r, title, description, 0)
}

func (h *Handlers) RenderSeerrMovieAction(w http.ResponseWriter, r *http.Request) {
	movieID, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || movieID <= 0 {
		http.Error(w, "Invalid movie ID", http.StatusBadRequest)
		return
	}

	state, err := h.seerrService.MovieState(r.Context(), movieID)
	actionState := string(state)
	if errors.Is(err, services.ErrSeerrNotAllowed) {
		actionState = "disabled"
	} else if err != nil {
		log.Warn("failed to retrieve Seerr movie state", "movieID", movieID, "error", err)
		actionState = seerrStateUnavailable
	}

	seerrURL := ""
	if actionState != string(services.SeerrMovieRequestable) && actionState != "disabled" {
		configuration := h.seerrService.Configuration()
		if configuration.BaseURL == "" {
			actionState = seerrStateUnavailable
		} else {
			seerrURL, err = url.JoinPath(configuration.BaseURL, "movie", url.PathEscape(strconv.FormatInt(movieID, 10)))
			if err != nil {
				log.Warn("failed to build Seerr movie URL", "movieID", movieID, "error", err)
				actionState = seerrStateUnavailable
			}
		}
	}

	if err := pages.SeerrMovieAction(movieID, actionState, seerrURL).Render(r.Context(), w); err != nil {
		log.Error("failed to render Seerr movie action", "movieID", movieID, "error", err)
		http.Error(w, "Failed to render Seerr movie action", http.StatusInternalServerError)
	}
}

func (h *Handlers) DeleteMovieFromList(w http.ResponseWriter, r *http.Request) {
	listIDstr := r.FormValue("list_id")
	movieIDstr := r.FormValue("movie_id")

	listID, err := strconv.ParseInt(listIDstr, 10, 64)
	if err != nil {
		log.Error("failed to parse list id to int", "listID", listIDstr, "error", err)
		RenderErrorToast(w, r, "Unexpected error", "An unexpected error occurred, please try again", 0)
		return
	}

	movieID, err := strconv.ParseInt(movieIDstr, 10, 64)
	if err != nil {
		log.Error("failed to parse movie id to int", "movieID", movieIDstr, "error", err)
		RenderErrorToast(w, r, "Unexpected error", "An unexpected error occurred, please try again", 0)
		return
	}

	log.Debug("removing movie from list", "listID", listID, "movieID", movieID)

	err = h.listService.DeleteMovieFromList(r.Context(), listID, movieID)
	if err != nil {
		log.Error("failed to delete movie from list", "listID", listID, "movieID", movieID, "error", err)
		RenderErrorToast(w, r, "Failed to Remove Movie", "An unexpected error occurred while removing the movie from the list", 0)
		return
	}

	log.Info("successfully removed movie from list", "listID", listID, "movieID", movieID)

	w.Header().Add("HX-Trigger", "refreshSidebar, refreshListGrid, refreshListStats")

	RenderSuccessToast(w, r, "Removed from List", "Movie has been removed from the list", 0)
}

func (h *Handlers) UpdateListDisplaySort(w http.ResponseWriter, r *http.Request) {
	listIDStr := chi.URLParam(r, "id")
	listID, err := strconv.ParseInt(listIDStr, 10, 64)
	if err != nil {
		RenderErrorToast(w, r, "Invalid List", "The selected list is not valid.", 0)
		return
	}

	displaySort := models.ListMovieSort(r.FormValue("sort"))
	if err := h.listService.SetListDisplaySort(r.Context(), listID, displaySort); err != nil {
		log.Error("failed to update list display sort", "listID", listID, "displaySort", displaySort, "error", err)
		RenderErrorToast(w, r, "Failed to Update Order", "Could not save the display order.", 0)
		return
	}

	w.Header().Add("HX-Trigger", "refreshListGrid")
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handlers) UpdateListDetails(w http.ResponseWriter, r *http.Request) {
	listID, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		RenderErrorToast(w, r, "Invalid List", "The selected list is not valid.", 0)
		return
	}

	title, err := utils.TrimAndValidateString(r.FormValue("title"), 100)
	if err != nil {
		RenderErrorToast(w, r, "Invalid Title", "Please provide a valid title for your list.", 4000)
		return
	}

	description, err := utils.TrimAndValidateString(r.FormValue("description"), 500)
	if err != nil {
		RenderErrorToast(w, r, "Invalid Description", "Description is too long.", 4000)
		return
	}

	var descriptionPtr *string
	if description != "" {
		descriptionPtr = &description
	}

	if err := h.listService.UpdateListDetails(r.Context(), listID, title, descriptionPtr); err != nil {
		log.Error("failed to update list details", "listID", listID, "error", err)
		RenderErrorToast(w, r, "Failed to Update List", "Could not save list details.", 0)
		return
	}

	w.Header().Set("HX-Redirect", fmt.Sprintf("/list/%d", listID))
	w.WriteHeader(http.StatusOK)
}

func (h *Handlers) ReorderListMovie(w http.ResponseWriter, r *http.Request) {
	listIDStr := chi.URLParam(r, "id")
	movieIDStr := r.FormValue("movie_id")
	move := r.FormValue("move")

	listID, err := strconv.ParseInt(listIDStr, 10, 64)
	if err != nil {
		log.Error("invalid list id for reorder", "listID", listIDStr, "error", err)
		RenderErrorToast(w, r, "Invalid List", "The list you are trying to reorder is not valid.", 0)
		return
	}

	movieID, err := strconv.ParseInt(movieIDStr, 10, 64)
	if err != nil {
		log.Error("invalid movie id for reorder", "movieID", movieIDStr, "error", err)
		RenderErrorToast(w, r, "Invalid Movie", "The movie you are trying to reorder is not valid.", 0)
		return
	}

	if err := h.listService.ReorderListMovie(r.Context(), listID, movieID, move); err != nil {
		log.Error("failed to reorder list movie", "listID", listID, "movieID", movieID, "move", move, "error", err)
		RenderErrorToast(w, r, "Failed to Reorder Movie", "An unexpected error occurred while updating the list order.", 0)
		return
	}

	w.Header().Add("HX-Trigger", "refreshSidebar, refreshListGrid")
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handlers) HomeLists(w http.ResponseWriter, r *http.Request) {
	lists, err := h.listService.GetAllLists(r.Context())
	if err != nil {
		log.Error("failed to get all lists for dialog", "error", err)
		RenderErrorToast(w, r, "Failed to Load Lists", "An unexpected error occurred while fetching your lists.", 0)
		return
	}

	if err := pages.HomeLists(lists).Render(r.Context(), w); err != nil {
		log.Error("failed to render sidebar", "error", err)
		http.Error(w, "Failed to render sidebar", http.StatusInternalServerError)
		return
	}
}

func (h *Handlers) ImportData(w http.ResponseWriter, r *http.Request) {
	err := r.ParseMultipartForm(32 << 20) // 32 MB
	if err != nil {
		log.Error("failed to parse multipart form", "error", err)
		RenderErrorToast(w, r, "Invalid Request", "Failed to process the upload.", 4000)
		return
	}

	file, _, err := r.FormFile("import-file")
	if err != nil {
		log.Error("failed to get file", "error", err)
		RenderErrorToast(w, r, "No File Selected", "Please select a file to import.", 4000)
		return
	}
	defer func() {
		if err := file.Close(); err != nil {
			log.Error("failed to close uploaded file", "error", err)
		}
	}()

	data, err := io.ReadAll(file)
	if err != nil {
		log.Error("failed to read file", "error", err)
		RenderErrorToast(w, r, "File Read Error", "Failed to read the uploaded file.", 4000)
		return
	}

	var allData models.ImportAllData
	if err := json.Unmarshal(data, &allData); err != nil {
		log.Error("failed to parse JSON", "error", err)
		RenderErrorToast(w, r, "Invalid File Format", "The file must be valid JSON matching the expected format.", 4000)
		return
	}

	totalMovies := 0
	for _, importMovie := range allData.Watched {
		totalMovies += len(importMovie.Movies)
	}
	for _, list := range allData.Lists {
		totalMovies += len(list.Movies)
	}

	if totalMovies == 0 {
		RenderErrorToast(w, r, "Empty File", "The file contains no movies to import.", 4000)
		return
	}

	ctx := context.WithoutCancel(r.Context())
	go func() {
		log.Info("HTMX import job started")
		if err := h.watchedService.ImportAll(ctx, allData); err != nil {
			log.Error("HTMX import job failed", "error", err)
			// Note: Cannot send toast from goroutine, error is logged only
		} else {
			log.Info("HTMX import job finished successfully")
			// Note: Cannot send toast from goroutine, success is logged only
		}
	}()

	RenderSuccessToast(w, r, "Import Started", "Your data is being imported. This may take a few moments.", 0)
}

func (h *Handlers) RenderAddToWatchlistButton(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	movieIDParam := chi.URLParam(r, "id")

	movieID, err := strconv.ParseInt(movieIDParam, 10, 64)
	if err != nil {
		log.Error("invalid list ID", "id", movieIDParam, "error", err)
		http.Error(w, "Invalid list ID", http.StatusBadRequest)
		return
	}

	isMovieInWatchlist := h.listService.IsMovieInWatchlist(ctx, movieID)

	if err := addtowatched.AddToWatched(movieID, isMovieInWatchlist).Render(r.Context(), w); err != nil {
		log.Error("failed to render add to list dialog", "error", err)
		http.Error(w, "Failed to render dialog", http.StatusInternalServerError)
		return
	}
}

func (h *Handlers) ListMovieGrid(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	listIDStr := chi.URLParam(r, "id")

	log.Debug("rendering list movie grid", "listID", listIDStr)

	listID, err := strconv.ParseInt(listIDStr, 10, 64)
	if err != nil {
		log.Error("invalid list ID", "id", listIDStr, "error", err)
		RenderErrorToast(w, r, "Invalid List", "Invalid list ID.", 0)
		return
	}

	viewData, err := h.listService.GetListViewData(ctx, listID, r.URL.Query().Get("edit"), time.Now())
	if err != nil {
		log.Error("failed to get list details", "listID", listIDStr, "error", err)
		RenderErrorToast(w, r, "Unexpected Error", "An unexpected error occurred, please try again.", 0)
		return
	}

	if err := listgrid.ListGrid(viewData).Render(ctx, w); err != nil {
		log.Error("failed to render list grid", "listID", listIDStr, "error", err)
		RenderErrorToast(w, r, "Unexpected Error", "An unexpected error occurred, please try again.", 0)
		return
	}
}

func (h *Handlers) ListStats(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	listIDStr := chi.URLParam(r, "id")

	log.Debug("rendering list stats", "listID", listIDStr)

	listID, err := strconv.ParseInt(listIDStr, 10, 64)
	if err != nil {
		log.Error("invalid list ID", "id", listIDStr, "error", err)
		RenderErrorToast(w, r, "Invalid List", "Invalid list ID.", 0)
		return
	}

	list, err := h.listService.GetListDetails(ctx, listID)
	if err != nil {
		log.Error("failed to get list details", "listID", listIDStr, "error", err)
		RenderErrorToast(w, r, "Unexpected Error", "An unexpected error occurred, please try again.", 0)
		return
	}

	if err := liststats.ListStats(*list).Render(ctx, w); err != nil {
		log.Error("failed to render list stats", "listID", listIDStr, "error", err)
		RenderErrorToast(w, r, "Unexpected Error", "An unexpected error occurred, please try again.", 0)
		return
	}
}

func resolveSidebarCurrentPage(currentURL, selectedPath string) string {
	if currentPage := sidebarCurrentPageFromPath(sidebarPathFromURL(currentURL)); currentPage != "" {
		return currentPage
	}

	return sidebarCurrentPageFromPath(sidebarPathFromURL(selectedPath))
}

func resolveSidebarListsOpen(currentPage, cookieValue string) bool {
	switch cookieValue {
	case "true":
		return true
	case "false":
		return false
	}

	return strings.HasPrefix(currentPage, "list_")
}

func sidebarPathFromURL(urlStr string) string {
	if urlStr == "" {
		return ""
	}

	u, err := url.Parse(urlStr)
	if err != nil {
		return ""
	}

	path := strings.TrimSpace(u.Path)
	if path == "" {
		return ""
	}

	if !strings.HasPrefix(path, "/") {
		path = "/" + path
	}

	if path != "/" {
		path = strings.TrimSuffix(path, "/")
	}

	return path
}

func sidebarCurrentPageFromPath(path string) string {
	switch path {
	case "/", "/home":
		return sidebarPageHome
	case "/watched":
		return "watched"
	case "/watchlist":
		return sidebarPageWatchlist
	case "/stats":
		return "stats"
	case "/admin/users":
		return "admin"
	}

	parts := strings.Split(strings.Trim(path, "/"), "/")
	if len(parts) == 2 && parts[0] == "wrapped" {
		if year, err := strconv.Atoi(parts[1]); err == nil && year > 0 && year <= 9999 {
			return "wrapped"
		}
	}
	if len(parts) == 2 && parts[0] == "list" {
		listID, err := strconv.ParseInt(parts[1], 10, 64)
		if err == nil && listID > 0 {
			return fmt.Sprintf("list_%d", listID)
		}
	}

	return ""
}
