package services

import (
	"bytes"
	"context"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	_ "image/jpeg"
	"image/png"
	"io"
	"math"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/marcosalvi-01/gowatch/internal/models"
	xdraw "golang.org/x/image/draw"
	"golang.org/x/image/font"
	"golang.org/x/image/font/basicfont"
	"golang.org/x/image/font/gofont/gobold"
	"golang.org/x/image/font/gofont/goregular"
	"golang.org/x/image/font/opentype"
	"golang.org/x/image/math/fixed"
	"golang.org/x/image/vector"
	_ "golang.org/x/image/webp"
)

var (
	wrappedCardBackground = color.RGBA{R: 9, G: 9, B: 11, A: 255}
	wrappedCardSurface    = color.RGBA{R: 27, G: 27, B: 30, A: 255}
	wrappedCardText       = color.RGBA{R: 244, G: 244, B: 245, A: 255}
	wrappedCardMuted      = color.RGBA{R: 161, G: 161, B: 170, A: 255}
	wrappedRegularFont    = sync.OnceValues(func() (*opentype.Font, error) {
		return opentype.Parse(goregular.TTF)
	})
	wrappedBoldFont = sync.OnceValues(func() (*opentype.Font, error) {
		return opentype.Parse(gobold.TTF)
	})
)

type wrappedCardCanvas struct {
	image  *image.RGBA
	normal *opentype.Font
	bold   *opentype.Font
	faces  map[string]font.Face
	photos map[string]image.Image
	err    error
}

// RenderWrappedCard uses already-fetched, year-scoped stats. Images are optional;
// absent or unavailable metadata images leave a neutral placeholder.
func RenderWrappedCard(ctx context.Context, stats *models.WrappedStats, theme string, images *TMDBImageService, icon image.Image) ([]byte, error) {
	var title string
	for _, candidate := range models.WrappedCardThemes(stats) {
		if candidate.ID == theme {
			title = candidate.Title
			break
		}
	}
	if title == "" {
		return nil, fmt.Errorf("unavailable Wrapped card theme %q", theme)
	}
	if icon == nil {
		return nil, fmt.Errorf("gowatch icon is required")
	}
	normal, err := wrappedRegularFont()
	if err != nil {
		return nil, fmt.Errorf("parse Wrapped regular font: %w", err)
	}
	bold, err := wrappedBoldFont()
	if err != nil {
		return nil, fmt.Errorf("parse Wrapped bold font: %w", err)
	}
	c := &wrappedCardCanvas{
		image:  image.NewRGBA(image.Rect(0, 0, 1080, 1920)),
		normal: normal,
		bold:   bold,
		faces:  make(map[string]font.Face),
		photos: make(map[string]image.Image),
	}
	defer func() {
		for _, face := range c.faces {
			_ = face.Close()
		}
	}()
	c.rect(c.image.Bounds(), wrappedCardBackground)
	xdraw.CatmullRom.Scale(c.image, image.Rect(72, 54, 136, 118), icon, icon.Bounds(), draw.Over, nil)
	c.text("GOWATCH WRAPPED", 156, 100, 25, false, wrappedCardMuted)
	c.text(fmt.Sprint(stats.Year), 72, 220, 100, true, wrappedCardText)
	c.lines(title, 72, 292, 936, 40, 2)
	paths := wrappedCardPhotoPaths(stats, theme)
	for _, path := range paths {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if images == nil || path == "" {
			continue
		}
		if _, loaded := c.photos[path]; loaded {
			continue
		}
		c.photos[path] = wrappedCardPhoto(ctx, images, path)
	}

	switch theme {
	case models.WrappedCardYear:
		c.year(stats)
	case models.WrappedCardMovies:
		c.movies(stats)
	case models.WrappedCardPeople:
		c.people(stats)
	case models.WrappedCardOpinions:
		c.opinions(stats)
	case models.WrappedCardHabits:
		c.habits(stats, paths)
	}
	c.rect(image.Rect(72, 1790, 1008, 1792), wrappedCardSurface)
	c.text("My year in movies", 72, 1840, 26, true, wrappedCardText)
	period := "Full year"
	if stats.ThroughDate.Month() != time.December || stats.ThroughDate.Day() != 31 {
		period = "Through " + stats.ThroughDate.Format("January 2, 2006")
	}
	c.text(period, 72, 1880, 23, false, wrappedCardMuted)
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if c.err != nil {
		return nil, c.err
	}
	var output bytes.Buffer
	if err := png.Encode(&output, c.image); err != nil {
		return nil, fmt.Errorf("encode Wrapped card PNG: %w", err)
	}
	return output.Bytes(), nil
}

func (c *wrappedCardCanvas) year(stats *models.WrappedStats) {
	c.text(fmt.Sprint(stats.TotalWatches), 72, 510, 112, true, wrappedCardText)
	c.text("watches", 72, 562, 32, false, wrappedCardMuted)
	c.text(fmt.Sprintf("%.0f hours", stats.TotalHours), 580, 475, 52, true, wrappedCardText)
	c.text(fmt.Sprintf("%d different movies", stats.UniqueMovies), 580, 535, 29, false, wrappedCardMuted)
	if len(stats.Genres) > 0 {
		c.text("TOP GENRE", 72, 660, 24, false, wrappedCardMuted)
		c.lines(stats.Genres[0].Name, 72, 725, 936, 52, 1)
	}
	if stats.HasRelevantActor() {
		person := stats.Actors[0]
		c.person("MOST-WATCHED ACTOR", person.Name, person.ProfilePath, fmt.Sprintf("%d watches", person.WatchCount), 790)
	}
	if stats.HasRelevantDirector() {
		person := stats.Directors[0]
		c.person("MOST-WATCHED DIRECTOR", person.Name, person.ProfilePath, fmt.Sprintf("%d watches", person.WatchCount), 1045)
	}
	if len(stats.HighestRated) > 0 {
		movie := stats.HighestRated[0]
		c.photo(movie.PosterPath, image.Rect(72, 1330, 252, 1600))
		c.text("HIGHEST-RATED MOVIE", 292, 1365, 24, false, wrappedCardMuted)
		c.lines(movie.Title, 292, 1430, 700, 42, 2)
		c.stars(movie.AverageRating, 292, 1540)
	}
}

func (c *wrappedCardCanvas) movies(stats *models.WrappedStats) {
	for i, movie := range stats.HighestRated[:min(len(stats.HighestRated), 5)] {
		y := 355 + i*277
		c.photo(movie.PosterPath, image.Rect(72, y, 222, y+225))
		c.text(fmt.Sprintf("#%d", i+1), 260, y+36, 27, false, wrappedCardMuted)
		c.lines(movie.Title, 260, y+94, 740, 38, 2)
		c.stars(movie.AverageRating, 260, y+185)
	}
}

func (c *wrappedCardCanvas) people(stats *models.WrappedStats) {
	y := 365
	if stats.HasRelevantActor() {
		person := stats.Actors[0]
		c.person("MOST-WATCHED ACTOR", person.Name, person.ProfilePath, fmt.Sprintf("%d watches", person.WatchCount), y)
		y += 330
	}
	if stats.HasRelevantDirector() {
		person := stats.Directors[0]
		c.person("MOST-WATCHED DIRECTOR", person.Name, person.ProfilePath, fmt.Sprintf("%d watches", person.WatchCount), y)
		y += 330
	}
	for i, person := range []*models.RatedPerson{stats.FavoriteActor, stats.FavoriteDirector} {
		if person == nil {
			continue
		}
		label := "HIGHEST-RATED ACTOR"
		if i == 1 {
			label = "HIGHEST-RATED DIRECTOR"
		}
		c.person(label, person.Name, person.ProfilePath, fmt.Sprintf("%d distinct rated movies", person.RatedMovieCount), y)
		c.stars(person.AverageRating, 290, y+210)
		y += 330
	}
}

func (c *wrappedCardCanvas) opinions(stats *models.WrappedStats) {
	y := 385
	for i, movie := range []*models.MovieRatingComparison{stats.MostAboveTMDB, stats.MostBelowTMDB} {
		if movie == nil || movie.TMDBScore == nil {
			continue
		}
		label := "I LIKED IT MORE"
		if i == 1 {
			label = "I LIKED IT LESS"
		}
		c.text(label, 72, y, 28, false, wrappedCardMuted)
		c.photo(movie.PosterPath, image.Rect(72, y+35, 322, y+410))
		c.lines(movie.Title, 370, y+90, 638, 42, 3)
		c.text("MY RATING", 370, y+280, 23, false, wrappedCardMuted)
		c.stars(movie.AverageRating, 370, y+305)
		c.text("TMDB", 370, y+380, 23, false, wrappedCardMuted)
		c.stars(*movie.TMDBScore/2, 370, y+405)
		y += 640
	}
	c.text("TMDB scores shown on a 5-star scale", 72, 1730, 24, false, wrappedCardMuted)
}

func (c *wrappedCardCanvas) habits(stats *models.WrappedStats, paths []string) {
	rows := [][2]string{
		{"THEATER / HOME", fmt.Sprintf("%d / %d watches", stats.TheaterWatches, stats.HomeWatches)},
		{"LONGEST STREAK", fmt.Sprintf("%d days", stats.LongestStreak.LongestDays)},
		{"BUSIEST MONTH", stats.PeakMonth.Period},
		{"REWATCHES", fmt.Sprint(stats.RewatchCount)},
	}
	for i, row := range rows {
		y := 370 + i*270
		c.rect(image.Rect(72, y, 1008, y+225), wrappedCardSurface)
		c.text(row[0], 102, y+55, 24, false, wrappedCardMuted)
		c.lines(row[1], 102, y+140, 876, 58, 1)
	}
	for i, path := range paths[:min(len(paths), 6)] {
		c.photo(path, image.Rect(72+i*158, 1500, 212+i*158, 1710))
	}
}

func wrappedCardPhotoPaths(stats *models.WrappedStats, theme string) []string {
	var paths []string
	if theme == models.WrappedCardYear || theme == models.WrappedCardPeople {
		if stats.HasRelevantActor() {
			paths = append(paths, stats.Actors[0].ProfilePath)
		}
		if stats.HasRelevantDirector() {
			paths = append(paths, stats.Directors[0].ProfilePath)
		}
		if theme == models.WrappedCardPeople {
			for _, person := range []*models.RatedPerson{stats.FavoriteActor, stats.FavoriteDirector} {
				if person != nil {
					paths = append(paths, person.ProfilePath)
				}
			}
		}
	}
	if theme == models.WrappedCardMovies || theme == models.WrappedCardYear {
		movies := stats.HighestRated
		limit := 5
		if theme == models.WrappedCardYear {
			limit = 1
		}
		for _, movie := range movies[:min(len(movies), limit)] {
			paths = append(paths, movie.PosterPath)
		}
	}
	if theme == models.WrappedCardOpinions {
		for _, movie := range []*models.MovieRatingComparison{stats.MostAboveTMDB, stats.MostBelowTMDB} {
			if movie != nil {
				paths = append(paths, movie.PosterPath)
			}
		}
	}
	if theme == models.WrappedCardHabits {
		seen := make(map[int64]bool)
		for i := len(stats.Watches) - 1; i >= 0 && len(paths) < 6; i-- {
			movie := stats.Watches[i]
			if !seen[movie.MovieID] {
				paths = append(paths, movie.PosterPath)
				seen[movie.MovieID] = true
			}
		}
	}
	return paths
}

func wrappedCardPhoto(ctx context.Context, images *TMDBImageService, path string) image.Image {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	filePath, err := images.GetCachedImage(ctx, "w342", path)
	if err != nil {
		return nil
	}
	// #nosec G304,G703 -- path comes from validated TMDB image cache resolver.
	file, err := os.Open(filePath)
	if err != nil {
		return nil
	}
	defer func() { _ = file.Close() }()
	config, _, err := image.DecodeConfig(io.LimitReader(file, 16<<20))
	if err != nil || config.Width <= 0 || config.Height <= 0 || int64(config.Width)*int64(config.Height) > 16_000_000 {
		return nil
	}
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		return nil
	}
	photo, _, err := image.Decode(io.LimitReader(file, 16<<20))
	if err != nil {
		return nil
	}
	return photo
}

func (c *wrappedCardCanvas) rect(bounds image.Rectangle, value color.Color) {
	draw.Draw(c.image, bounds, image.NewUniform(value), image.Point{}, draw.Src)
}

func (c *wrappedCardCanvas) face(size int, bold bool) font.Face {
	key := fmt.Sprintf("%d/%t", size, bold)
	if face, ok := c.faces[key]; ok {
		return face
	}
	source := c.normal
	if bold {
		source = c.bold
	}
	face, err := opentype.NewFace(source, &opentype.FaceOptions{Size: float64(size), DPI: 72, Hinting: font.HintingFull})
	if err != nil {
		c.err = fmt.Errorf("create Wrapped font face: %w", err)
		return basicfont.Face7x13
	}
	c.faces[key] = face
	return face
}

func (c *wrappedCardCanvas) text(text string, x, y, size int, bold bool, value color.Color) {
	drawer := font.Drawer{Dst: c.image, Src: image.NewUniform(value), Face: c.face(size, bold), Dot: fixed.P(x, y)}
	drawer.DrawString(text)
}

func (c *wrappedCardCanvas) lines(text string, x, y, width, size, limit int) {
	face := c.face(size, true)
	words := strings.Fields(text)
	for line := 0; line < limit && len(words) > 0; line++ {
		value := words[0]
		words = words[1:]
		for len(words) > 0 && font.MeasureString(face, value+" "+words[0]).Ceil() <= width {
			value += " " + words[0]
			words = words[1:]
		}
		if font.MeasureString(face, value).Ceil() > width || (line == limit-1 && len(words) > 0) {
			runes := []rune(value)
			for len(runes) > 0 && font.MeasureString(face, string(runes)+"…").Ceil() > width {
				runes = runes[:len(runes)-1]
			}
			value = string(runes) + "…"
		}
		c.text(value, x, y+line*(size+10), size, true, wrappedCardText)
	}
}

func (c *wrappedCardCanvas) photo(path string, bounds image.Rectangle) {
	photo := c.photos[path]
	c.rect(bounds, wrappedCardSurface)
	if photo == nil {
		c.text("No image", bounds.Min.X+12, bounds.Min.Y+bounds.Dy()/2, 19, false, wrappedCardMuted)
		return
	}
	source := photo.Bounds()
	targetRatio := float64(bounds.Dx()) / float64(bounds.Dy())
	if float64(source.Dx())/float64(source.Dy()) > targetRatio {
		width := int(float64(source.Dy()) * targetRatio)
		source.Min.X += (source.Dx() - width) / 2
		source.Max.X = source.Min.X + width
	} else {
		height := int(float64(source.Dx()) / targetRatio)
		source.Min.Y += (source.Dy() - height) / 2
		source.Max.Y = source.Min.Y + height
	}
	xdraw.CatmullRom.Scale(c.image, bounds, photo, source, draw.Over, nil)
}

func (c *wrappedCardCanvas) person(label, name, path, detail string, y int) {
	c.photo(path, image.Rect(72, y, 252, y+250))
	c.text(label, 290, y+33, 23, false, wrappedCardMuted)
	c.lines(name, 290, y+95, 718, 42, 2)
	c.text(detail, 290, y+175, 26, false, wrappedCardMuted)
}

func (c *wrappedCardCanvas) stars(score float64, x, y int) {
	score = min(5, max(0, score))
	rasterizer := vector.NewRasterizer(40, 40)
	for point := range 10 {
		angle := -math.Pi/2 + float64(point)*math.Pi/5
		radius := 8.0
		if point%2 == 0 {
			radius = 19
		}
		px := float32(20 + math.Cos(angle)*radius)
		py := float32(20 + math.Sin(angle)*radius)
		if point == 0 {
			rasterizer.MoveTo(px, py)
		} else {
			rasterizer.LineTo(px, py)
		}
	}
	rasterizer.ClosePath()
	mask := image.NewAlpha(image.Rect(0, 0, 40, 40))
	rasterizer.Draw(mask, mask.Bounds(), image.White, image.Point{})
	for star := range 5 {
		bounds := image.Rect(x+star*48, y, x+star*48+40, y+40)
		colors := image.NewRGBA(mask.Bounds())
		draw.Draw(colors, colors.Bounds(), image.NewUniform(wrappedCardSurface), image.Point{}, draw.Src)
		fraction := min(1, max(0, score-float64(star)))
		fill := image.Rect(0, 0, int(math.Round(40*fraction)), 40)
		draw.Draw(colors, fill, image.NewUniform(wrappedCardText), image.Point{}, draw.Src)
		draw.DrawMask(c.image, bounds, colors, image.Point{}, mask, image.Point{}, draw.Over)
	}
	c.text(fmt.Sprintf("%.1f/5", score), x+260, y+30, 28, false, wrappedCardMuted)
}
