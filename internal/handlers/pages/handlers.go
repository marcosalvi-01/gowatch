// Package pages contains HTTP handlers that serve page contents in HTML.
package pages

import (
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/marcosalvi-01/gowatch/internal/common"
	"github.com/marcosalvi-01/gowatch/internal/handlers/htmx"
	"github.com/marcosalvi-01/gowatch/internal/middleware"
	"github.com/marcosalvi-01/gowatch/internal/services"
	"github.com/marcosalvi-01/gowatch/internal/ui/pages"
	"github.com/marcosalvi-01/gowatch/logging"

	"github.com/a-h/templ"
	"github.com/go-chi/chi/v5"
)

const (
	htmxRequestHeader        = "HX-Request"
	htmxHistoryRestoreHeader = "HX-History-Restore-Request"
	htmxRequestHeaderValue   = "true"
	maxSearchQueryLength     = 255
	sessionCookieName        = "session_id"
	watchedPagePath          = "/watched"
)

var log = logging.Get("pages")

type Handlers struct {
	movieService   *services.MovieService
	watchedService *services.WatchedService
	listService    *services.ListService
	homeService    *services.HomeService
	authService    *services.AuthService
	seerrService   *services.SeerrService
}

func NewHandlers(
	movieService *services.MovieService,
	watchedService *services.WatchedService,
	listService *services.ListService,
	homeService *services.HomeService,
	authService *services.AuthService,
	seerrService *services.SeerrService,
) *Handlers {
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
	log.Info("registering page routes")

	r.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/home", http.StatusFound)
	})

	r.Get("/login", h.LoginPage)
	r.Get("/register", h.RegisterPage)
	r.Post("/register", h.RegisterPost)
	r.Post("/login", h.LoginPost)

	r.Group(func(r chi.Router) {
		r.Use(middleware.AuthMiddleware(*h.authService))

		r.Get(watchedPagePath, h.WatchedPage)
		r.Get("/home", h.HomePage)
		r.Get("/search", h.SearchPage)
		r.Get("/movie/{id}", h.MoviePage)
		r.Get("/person/{id}", h.PersonPage)
		r.Get("/list/{id}", h.ListPage)
		r.Get("/watchlist", h.Watchlist)
		r.Get("/stats", h.StatsPage)
		r.Get("/wrapped/{year}", h.WrappedPage)
		r.Post("/logout", h.LogoutPost)
		r.Get("/change-password", h.ChangePasswordPage)
		r.Post("/change-password", h.ChangePasswordPost)

		r.Route("/admin", func(r chi.Router) {
			r.Get("/users", h.AdminUsersPage)
			r.Delete("/users/{id}", h.AdminDeleteUser)
			r.Post("/users/{id}/reset-password", h.AdminResetPassword)
		})
	})
}

func shouldRenderContentFragment(r *http.Request) bool {
	if r == nil {
		return false
	}

	if r.Header.Get(htmxRequestHeader) != htmxRequestHeaderValue {
		return false
	}

	return r.Header.Get(htmxHistoryRestoreHeader) != htmxRequestHeaderValue
}

func renderContentPage(w http.ResponseWriter, r *http.Request, component templ.Component) {
	if shouldRenderContentFragment(r) {
		templ.Handler(component, templ.WithFragments("content")).ServeHTTP(w, r)
		return
	}
	templ.Handler(component).ServeHTTP(w, r)
}

func (h *Handlers) setSessionCookie(w http.ResponseWriter, value string, maxAge int) {
	// #nosec G124 -- secure flag is environment-driven; HTTP local dev needs Secure=false.
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookieName,
		Value:    value,
		Path:     "/",
		MaxAge:   maxAge,
		HttpOnly: true,
		Secure:   h.authService.HTTPS,
		SameSite: http.SameSiteLaxMode,
	})
}

func (h *Handlers) HomePage(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	log.Debug("serving home page")

	homeData, err := h.homeService.GetHomeData(ctx)
	if err != nil {
		log.Error("failed to retrieve home data", "error", err)
		render500Error(w, r)
		return
	}

	user, err := common.GetUser(ctx)
	if err != nil {
		log.Error("failed to retrieve user from context", "error", err)
		render500Error(w, r)
		return
	}

	renderContentPage(w, r, pages.Home(user.Name, *homeData))

	log.Info("home page served successfully")
}

func (h *Handlers) WatchedPage(w http.ResponseWriter, r *http.Request) {
	log.Debug("serving watched movies page")

	movies, err := h.watchedService.GetWatchedHistory(r.Context())
	if err != nil {
		log.Error("failed to retrieve watched movies", "error", err)
		render500Error(w, r)
		return
	}

	query := pages.WatchedHistoryQuery(r.URL.Query())
	if r.URL.Query().Has("reset") || r.URL.Query().Has("apply_range") || r.URL.Query().Has("apply_release") {
		pushURL := watchedPagePath
		if encoded := query.Encode(); encoded != "" {
			pushURL += "?" + encoded
		}
		w.Header().Set("HX-Push-Url", pushURL)
	}
	state, validation := pages.ParseWatchedHistoryState(query)
	appliedState := state
	if validation != "" {
		appliedState, _ = pages.ParseWatchedHistoryState(nil)
		if r.Header.Get(htmxRequestHeader) == htmxRequestHeaderValue {
			pushURL := watchedPagePath
			if previousURL, parseErr := url.Parse(r.Referer()); parseErr == nil && previousURL.Path == watchedPagePath {
				pushURL = previousURL.RequestURI()
				if previousState, previousValidation := pages.ParseWatchedHistoryState(previousURL.Query()); previousValidation == "" {
					appliedState = previousState
				}
			}
			w.Header().Set("HX-Push-Url", pushURL)
		}
	}
	page := pages.PrepareWatchedHistory(movies, appliedState, time.Now())
	page.State = state
	page.State.Validation = validation

	if r.Header.Get("HX-Target") == "watched-content" && shouldRenderContentFragment(r) {
		templ.Handler(pages.WatchedContent(page)).ServeHTTP(w, r)
		return
	}
	renderContentPage(w, r, pages.Watched(page))

	log.Info("watched movies page served successfully", "watchCount", len(movies), "filteredCount", page.Count)
}

func (h *Handlers) MoviePage(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	paramID := chi.URLParam(r, "id")

	id, err := strconv.ParseInt(paramID, 10, 64)
	if err != nil {
		log.Error("invalid movie ID", "id", paramID, "error", err)
		http.Error(w, "Invalid movie ID", http.StatusBadRequest)
		return
	}

	canRequestSeerr := h.seerrService.Configuration().BaseURL != ""

	log.Debug("serving movie page", "movieID", id)

	movie, err := h.movieService.GetMovieDetails(ctx, id)
	if err != nil {
		log.Error("failed to get movie details", "movieID", id, "error", err)
		render500Error(w, r)
		return
	}

	rec, err := h.watchedService.GetWatchedMovieRecordsByID(ctx, id)
	if err != nil {
		log.Error("failed to get watched records", "movieID", id, "error", err)
		render500Error(w, r)
		return
	}

	isInWatchlist := h.listService.IsMovieInWatchlist(ctx, id)
	lists, err := h.listService.GetAllLists(ctx)
	if err != nil {
		log.Error("failed to get lists", "movieID", id, "error", err)
		render500Error(w, r)
		return
	}

	renderContentPage(w, r, pages.Movie(*movie, rec, isInWatchlist, len(lists) > 0, canRequestSeerr))

	log.Info("movie page served successfully", "movieID", id, "title", movie.Movie.Title)
}

func (h *Handlers) PersonPage(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	paramID := chi.URLParam(r, "id")

	id, err := strconv.ParseInt(paramID, 10, 64)
	if err != nil {
		log.Error("invalid person ID", "id", paramID, "error", err)
		http.Error(w, "Invalid person ID", http.StatusBadRequest)
		return
	}

	log.Debug("serving person page", "personID", id)

	personDetails, err := h.movieService.GetPersonDetails(ctx, id)
	if err != nil {
		log.Error("failed to get person details", "personID", id, "error", err)
		render500Error(w, r)
		return
	}

	filmographyState := pages.ParsePersonFilmographyState(r.URL.Query())
	var watched map[int64]bool
	if filmographyState.Watched != "all" {
		days, err := h.watchedService.GetAllWatchedMoviesInDay(ctx)
		if err != nil {
			log.Error("failed to get watched movies", "personID", id, "error", err)
			render500Error(w, r)
			return
		}
		watched = make(map[int64]bool)
		for _, day := range days {
			for _, movie := range day.Movies {
				watched[movie.MovieDetails.Movie.ID] = true
			}
		}
	}
	hxTarget := r.Header.Get("HX-Target")
	if strings.HasPrefix(hxTarget, "person-filmography-more-") {
		templ.Handler(pages.PersonFilmographyPage(*personDetails, filmographyState, watched)).ServeHTTP(w, r)
		return
	}
	if hxTarget == "person-filmography" {
		templ.Handler(pages.PersonFilmography(*personDetails, filmographyState, watched)).ServeHTTP(w, r)
		return
	}

	activity, err := h.watchedService.GetPersonWatchActivity(ctx, id)
	if err != nil {
		log.Error("failed to get person watch activity", "personID", id, "error", err)
		render500Error(w, r)
		return
	}

	renderContentPage(w, r, pages.Person(*personDetails, activity, filmographyState, watched))

	log.Info("person page served successfully", "personID", id, "name", personDetails.Name)
}

func (h *Handlers) SearchPage(w http.ResponseWriter, r *http.Request) {
	rawQuery := r.URL.Query().Get("q")
	// don't use utils.TrimAndValidateString here because empty queries are valid (show empty search state)
	query := strings.TrimSpace(rawQuery)

	if len(query) > maxSearchQueryLength {
		log.Error("invalid search query", "query", query, "error", "input exceeds maximum length")
		http.Error(w, "Invalid search query", http.StatusBadRequest)
		return
	}

	log.Debug("serving search page", "query", query)

	// empty results page if the query is empty
	if query == "" {
		if shouldRenderContentFragment(r) {
			w.Header().Add("HX-Trigger", "refreshSidebar")
		}
		renderContentPage(w, r, pages.Search("", nil))

		log.Info("search page served successfully", "query", query, "resultCount", 0)
		return
	}

	results, err := h.movieService.SearchMulti(r.Context(), query)
	if err != nil {
		log.Error("failed to search for movies and people", "query", query, "error", err)
		render500Error(w, r)
		return
	}

	log.Debug("found search results", "query", query, "resultCount", len(results))

	if shouldRenderContentFragment(r) {
		w.Header().Add("HX-Trigger", "refreshSidebar")
	}
	renderContentPage(w, r, pages.Search(query, results))

	log.Info("search page served successfully", "query", query, "resultCount", len(results))
}

func (h *Handlers) ListPage(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	paramID := chi.URLParam(r, "id")

	id, err := strconv.ParseInt(paramID, 10, 64)
	if err != nil {
		log.Error("invalid list ID", "id", paramID, "error", err)
		http.Error(w, "Invalid list ID", http.StatusBadRequest)
		return
	}

	log.Debug("serving list page", "listID", id)

	viewData, err := h.listService.GetListViewData(ctx, id, r.URL.Query().Get("edit"), time.Now())
	if err != nil {
		log.Error("failed to get list details", "listID", id, "error", err)
		render500Error(w, r)
		return
	}
	if viewData.List.IsWatchlist {
		if r.Header.Get(htmxRequestHeader) == htmxRequestHeaderValue {
			w.Header().Set("HX-Redirect", "/watchlist")
			w.WriteHeader(http.StatusOK)
		} else {
			http.Redirect(w, r, "/watchlist", http.StatusFound)
		}
		return
	}
	log.Debug("fetched list details", "listID", id, "movieCount", len(viewData.List.Movies))

	renderContentPage(w, r, pages.List(viewData))

	log.Info("list page served successfully", "listID", id, "name", viewData.List.Name, "movieCount", len(viewData.List.Movies))
}

func (h *Handlers) StatsPage(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	const maxLimit = 100

	limit := 5
	limitStr := r.URL.Query().Get("limit")
	if limitStr != "" {
		if parsed, err := strconv.Atoi(limitStr); err == nil && parsed > 0 {
			limit = min(parsed, maxLimit)
		}
	}

	log.Debug("serving stats page")

	stats, err := h.watchedService.GetWatchedStats(ctx, limit)
	if err != nil {
		log.Error("failed to retrieve watched stats", "error", err)
		render500Error(w, r)
		return
	}

	log.Debug("retrieved watched stats", "totalWatched", stats.TotalWatched)

	renderContentPage(w, r, pages.Stats(stats, limit, pages.ParseStatsRankingState(r.URL.Query())))

	log.Info("stats page served successfully")
}

func (h *Handlers) WrappedPage(w http.ResponseWriter, r *http.Request) {
	year, err := strconv.Atoi(chi.URLParam(r, "year"))
	if err != nil || year < 1 || year > 9999 {
		http.Error(w, "Invalid Wrapped year", http.StatusBadRequest)
		return
	}

	stats, err := h.watchedService.GetWrappedStats(r.Context(), year)
	if err != nil {
		log.Error("failed to retrieve Wrapped stats", "year", year, "error", err)
		render500Error(w, r)
		return
	}

	if stats.TotalWatches == 0 {
		renderContentPage(w, r, pages.WrappedEmpty(year))
		return
	}

	renderContentPage(w, r, pages.Wrapped(stats, r.URL.Query().Get("play") == "1"))
}

func (h *Handlers) LoginPage(w http.ResponseWriter, r *http.Request) {
	log.Debug("serving login page")

	templ.Handler(pages.Login()).ServeHTTP(w, r)
}

func (h *Handlers) RegisterPage(w http.ResponseWriter, r *http.Request) {
	log.Debug("serving registration page")

	templ.Handler(pages.Register()).ServeHTTP(w, r)
}

func (h *Handlers) LoginPost(w http.ResponseWriter, r *http.Request) {
	log.Debug("processing login request")
	email := r.FormValue("email")
	password := r.FormValue("password")

	if email == "" || password == "" {
		htmx.RenderErrorToast(w, r, "Missing fields", "Please fill in all fields", 0)
		return
	}

	user, err := h.authService.AuthenticateUser(r.Context(), email, password)
	if err != nil {
		log.Error("Authentication failed", "error", err)
		htmx.RenderErrorToast(w, r, "Login failed", "Invalid email or password", 0)
		return
	}

	log.Info("user authenticated successfully", "userID", user.ID)

	sessionID, err := h.authService.CreateSession(r.Context(), user.ID)
	if err != nil {
		log.Error("Failed to create session", "error", err)
		htmx.RenderErrorToast(w, r, "Login failed", "Please try logging in manually", 0)
		return
	}

	log.Info("login session created", "userID", user.ID)

	h.setSessionCookie(w, sessionID, int(h.authService.SessionExpiry))

	if user.PasswordResetRequired {
		w.Header().Add("HX-Redirect", "/change-password")
		w.WriteHeader(http.StatusOK)
		return
	}

	w.Header().Add("HX-Redirect", "/home")
	w.WriteHeader(http.StatusOK)
}

func (h *Handlers) RegisterPost(w http.ResponseWriter, r *http.Request) {
	log.Debug("processing registration request")
	email := r.FormValue("email")
	name := r.FormValue("name")
	password := r.FormValue("password")
	confirmPassword := r.FormValue("confirm_password")

	if email == "" || name == "" || password == "" || confirmPassword == "" {
		htmx.RenderErrorToast(w, r, "Missing fields", "Please fill in all fields", 0)
		return
	}

	if password != confirmPassword {
		htmx.RenderErrorToast(w, r, "Passwords don't match", "Please make sure both passwords are the same", 0)
		return
	}

	if ok, why := ValidatePassword(password); !ok {
		htmx.RenderErrorToast(w, r, "Password is too weak", why, 0)
		return
	}

	userID, err := h.authService.CreateUser(r.Context(), email, name, password)
	if err != nil {
		log.Error("Failed to create user", "error", err)
		htmx.RenderErrorToast(w, r, "Registration failed", "This email might already be registered", 0)
		return
	}

	log.Info("user registered successfully", "userID", userID)

	// Check if this is the first user and assign any existing nil user data to them
	count, err := h.authService.CountUsers(r.Context())
	if err != nil {
		log.Error("failed to count users", "error", err, "userID", userID)
		// Continue with registration even if we can't check user count
		// The user is already created, so we shouldn't fail here
	} else if count <= 1 {
		// This is the first user, attempt to migrate any existing nil user data
		err := h.authService.AssignNilUserLists(r.Context(), &userID)
		if err != nil {
			log.Error("failed to assign nil user lists to first user", "error", err, "userID", userID)
			htmx.RenderErrorToast(w, r, "Data migration warning", "Your account was created but some data may not have transferred correctly", 0)
			return
		}
		log.Info("successfully assigned nil user lists to first user", "userID", userID)

		err = h.authService.AssignNilUserWatched(r.Context(), &userID)
		if err != nil {
			log.Error("failed to assign nil user watched items to first user", "error", err, "userID", userID)
			htmx.RenderErrorToast(w, r, "Data migration warning", "Your account was created but watched items may not have transferred correctly", 0)
			return
		}
		log.Info("successfully assigned nil user watched items to first user", "userID", userID)

		// set the user as admin
		err = h.authService.SetUserAsAdmin(r.Context(), userID)
		if err != nil {
			log.Error("failed to set user as admin", "error", err, "userID", userID)
			htmx.RenderErrorToast(w, r, "Admin setup failed", "Your account was created but admin privileges could not be set", 0)
			return
		}
	}

	sessionID, err := h.authService.CreateSession(r.Context(), userID)
	if err != nil {
		log.Error("Failed to create session", "error", err)
		htmx.RenderErrorToast(w, r, "Login failed", "Please try logging in manually", 0)
		return
	}

	log.Info("registration session created", "userID", userID)

	h.setSessionCookie(w, sessionID, int(h.authService.SessionExpiry))

	w.Header().Add("HX-Redirect", "/home")
	w.WriteHeader(http.StatusOK)
}

func ValidatePassword(password string) (bool, string) {
	var (
		hasUpper  bool
		hasLower  bool
		hasNumber bool
	)

	if len(password) < 8 {
		return false, "Password must be at least 8 characters long"
	}

	for _, char := range password {
		switch {
		case unicode.IsUpper(char):
			hasUpper = true
		case unicode.IsLower(char):
			hasLower = true
		case unicode.IsNumber(char):
			hasNumber = true
		}
	}

	if !hasUpper {
		return false, "Password must contain at least one uppercase letter"
	}
	if !hasLower {
		return false, "Password must contain at least one lowercase letter"
	}
	if !hasNumber {
		return false, "Password must contain at least one number"
	}

	return true, "Password is valid"
}

func (h *Handlers) LogoutPost(w http.ResponseWriter, r *http.Request) {
	log.Debug("processing logout request")

	cookie, err := r.Cookie(sessionCookieName)
	if err != nil {
		log.Warn("no session cookie found during logout")
		http.Redirect(w, r, "/login", http.StatusFound)
		return
	}

	err = h.authService.Logout(r.Context(), cookie.Value)
	if err != nil {
		log.Error("failed to logout", "error", err)
		// Continue with logout even if deletion fails
	}

	// Clear the session cookie
	h.setSessionCookie(w, "", -1)

	w.Header().Add("HX-Redirect", "/login")
	w.WriteHeader(http.StatusOK)
}

func (h *Handlers) AdminUsersPage(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, err := common.GetUser(ctx)
	if err != nil || !user.Admin {
		log.Warn("unauthorized access attempt to admin page", "userID", user.ID)
		http.Redirect(w, r, "/home", http.StatusFound)
		return
	}

	users, err := h.authService.GetAllUsersWithStats(ctx)
	if err != nil {
		log.Error("failed to retrieve users for admin page", "error", err)
		render500Error(w, r)
		return
	}
	renderContentPage(w, r, pages.AdminUsers(users))
}

func (h *Handlers) AdminDeleteUser(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	admin, err := common.GetUser(ctx)
	if err != nil || !admin.Admin {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	targetUserIDStr := chi.URLParam(r, "id")
	targetUserID, err := strconv.ParseInt(targetUserIDStr, 10, 64)
	if err != nil {
		http.Error(w, "Invalid user ID", http.StatusBadRequest)
		return
	}

	if targetUserID == admin.ID {
		htmx.RenderErrorToast(w, r, "Action denied", "You cannot delete yourself!", 0)
		return
	}

	err = h.authService.DeleteUser(ctx, targetUserID)
	if err != nil {
		log.Error("failed to delete user", "userID", targetUserID, "error", err)
		htmx.RenderErrorToast(w, r, "Deletion failed", "Could not delete user", 0)
		return
	}

	htmx.RenderSuccessToast(w, r, "User deleted", "Account has been permanently removed", 0)
	w.WriteHeader(http.StatusOK)
}

func (h *Handlers) AdminResetPassword(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	admin, err := common.GetUser(ctx)
	if err != nil || !admin.Admin {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	targetUserIDStr := chi.URLParam(r, "id")
	targetUserID, err := strconv.ParseInt(targetUserIDStr, 10, 64)
	if err != nil {
		http.Error(w, "Invalid user ID", http.StatusBadRequest)
		return
	}

	newPass, err := h.authService.RequirePasswordReset(ctx, targetUserID)
	if err != nil {
		log.Error("failed to reset user password", "userID", targetUserID, "error", err)
		htmx.RenderErrorToast(w, r, "Reset failed", "Could not reset password", 0)
		return
	}

	htmx.RenderSuccessToast(w, r, "Password reset", fmt.Sprintf("Password has been reset to: %s", newPass), 0)
}

func (h *Handlers) ChangePasswordPage(w http.ResponseWriter, r *http.Request) {
	log.Debug("serving change password page")

	ctx := r.Context()
	user, err := common.GetUser(ctx)
	if err != nil {
		log.Error("failed to get user from context", "error", err)
		http.Error(w, "Authentication required", http.StatusUnauthorized)
		return
	}

	if !user.PasswordResetRequired {
		w.Header().Add("HX-Redirect", "/home")
		w.WriteHeader(http.StatusOK)
		return
	}

	templ.Handler(pages.ChangePassword()).ServeHTTP(w, r)
}

func (h *Handlers) ChangePasswordPost(w http.ResponseWriter, r *http.Request) {
	log.Debug("processing change password request")
	ctx := r.Context()
	user, err := common.GetUser(ctx)
	if err != nil {
		log.Error("failed to get user from context", "error", err)
		htmx.RenderErrorToast(w, r, "Authentication Error", "Please log in again", 0)
		return
	}
	password := r.FormValue("password")
	confirmPassword := r.FormValue("confirm_password")

	if password == "" || confirmPassword == "" {
		htmx.RenderErrorToast(w, r, "Missing fields", "Please fill in all fields", 0)
		return
	}

	if password != confirmPassword {
		htmx.RenderErrorToast(w, r, "Passwords don't match", "Please make sure both passwords are the same", 0)
		return
	}

	if ok, why := ValidatePassword(password); !ok {
		htmx.RenderErrorToast(w, r, "Password is too weak", why, 0)
		return
	}

	err = h.authService.UpdateUserPassword(ctx, user.ID, password)
	if err != nil {
		log.Error("failed to update user password", "userID", user.ID, "error", err)
		htmx.RenderErrorToast(w, r, "Password Update Failed", "An error occurred while updating your password. Please try again.", 0)
		return
	}

	err = h.authService.ClearPasswordResetRequired(ctx, user.ID)
	if err != nil {
		log.Error("failed to clear password reset flag", "userID", user.ID, "error", err)
		htmx.RenderErrorToast(w, r, "Setup Error", "Password updated but please contact admin if you see this message.", 0)
		return
	}

	log.Info("user password changed successfully", "userID", user.ID)

	sessionID, err := h.authService.CreateSession(r.Context(), user.ID)
	if err != nil {
		log.Error("Failed to create session", "error", err)
		htmx.RenderErrorToast(w, r, "Login failed", "Please try logging in manually", 0)
		return
	}

	log.Info("registration session created", "userID", user.ID)

	h.setSessionCookie(w, sessionID, int(h.authService.SessionExpiry))

	w.Header().Add("HX-Redirect", "/home")
	w.WriteHeader(http.StatusOK)
}

func (h *Handlers) Watchlist(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	log.Debug("serving watchlist page")

	userID, err := common.GetUser(ctx)
	if err != nil {
		log.Error("failed to retrieve user from context", "error", err)
		render500Error(w, r)
		return
	}

	list, err := h.listService.GetWatchlist(ctx)
	if err != nil {
		log.Error("failed to get list details", "userID", userID, "error", err)
		render500Error(w, r)
		return
	}
	log.Debug("fetched watchlist details", "userID", userID, "movieCount", len(list.Movies))
	viewData := h.listService.BuildListViewData(list, services.IsListEditing(r.URL.Query().Get("edit")), time.Now())

	renderContentPage(w, r, pages.List(viewData))

	log.Info("watchlist page served successfully", "userID", userID, "movieCount", len(list.Movies))
}
