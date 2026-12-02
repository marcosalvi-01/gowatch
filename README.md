# Gowatch

[![Build](https://img.shields.io/github/actions/workflow/status/marcosalvi-01/gowatch/ci-build-and-push.yaml)](https://github.com/marcosalvi-01/gowatch/actions)
[![Docker Image](https://img.shields.io/badge/docker-ghcr.io%2Fmarcosalvi--01%2Fgowatch-blue)](https://github.com/marcosalvi-01/gowatch/pkgs/container/gowatch)
[![License: AGPL v3 or later](https://img.shields.io/badge/License-AGPLv3%2B-blue.svg)](LICENSE)

I made Gowatch for myself to track movies and look at cool stats. It's also a project for learning HTMX, Templ, and Tailwind CSS. If you want to use it's cool too!

It's self-hosted, stores data in SQLite, and uses [Seerr](https://github.com/seerr-team/seerr) for metadata, movie requests, and download status.

![Watching activity with a calendar heatmap and monthly, yearly, and weekday charts](screenshots/stats-activity.png)

## Features

- Watch history with dates, ratings, rewatches, and home/theater tracking.
- Stats: activity calendars, watching trends, genres, ratings, and most-watched people.
- Watchlist and custom lists.
- Movie and person pages with personal activity, recommendations, and filterable filmographies.
- Seerr requests and download status.
- Separate user accounts and an admin panel.

## Screenshots

<details>
<summary>Statistics: totals, people, genres, ratings, and more</summary>

![Watch totals, ratings, rewatches, streaks, and an activity calendar](screenshots/stats.png)

![Most-watched movies, actors, directors, crew, and studios](screenshots/stats-people.png)

![Genre trends, languages, theater versus home watches, and release years](screenshots/stats-taste.png)

![Rating distributions, monthly averages, and ratings by release decade](screenshots/stats-ratings.png)

![Watchlist age and runtime, movie budgets, and box-office returns](screenshots/stats-watchlist.png)

</details>

<details>
<summary>Watch history</summary>

![Watched movies grouped by date](screenshots/watched.png)

</details>

<details>
<summary>Movie details, personal activity, and recommendations</summary>

![Alien with movie details, ratings, and personal watch activity](screenshots/movie.png)

![Personal activity for Alien, with watch counts, average rating, and expanded watch history](screenshots/movie-activity.png)

![Recommended and similar movies below Alien's cast, crew, and trailers](screenshots/movie-related.png)

</details>

<details>
<summary>People, personal rankings, and filterable filmographies</summary>

![Ridley Scott's biography and personal details](screenshots/person.png)

![Personal activity for Ridley Scott, with watch totals, director rankings, and expanded watch history](screenshots/person-activity.png)

![Ridley Scott's filmography filtered to directing credits, with watch-status options](screenshots/person-filters.png)

</details>

<details>
<summary>Custom lists</summary>

![Alien Universe list with custom movie order and timeline notes](screenshots/lists.png)

</details>

## Quick start

Requires a [Seerr](https://github.com/seerr-team/seerr) instance for metadata, movie requests, and download status. Requests use the account and default profile of the user who created the API key.

`docker-compose.yaml`

```yaml
services:
  gowatch:
    image: ghcr.io/marcosalvi-01/gowatch:latest
    ports:
      - "8080:8080"
    env_file: .env
    volumes:
      - gowatch-data:/var/lib/gowatch
    restart: unless-stopped

volumes:
  gowatch-data:
```

`.env`

```env
SEERR_BASE_URL=https://seerr.example.com # Your Seerr URL, reachable from the container
SEERR_API_KEY=your_seerr_api_key        # API key from your Seerr instance
```

Web UI: `http://your-host:8080`. The first registered account becomes the admin.

## Configuration

Set these in `.env` when using the Compose setup above:

| Variable                 | Default            | Purpose                                                    |
| ------------------------ | ------------------ | ---------------------------------------------------------- |
| `SEERR_BASE_URL`         | Required           | Seerr instance URL                                         |
| `SEERR_API_KEY`          | Required           | Seerr API key                                              |
| `DB_PATH`                | `/var/lib/gowatch` | Directory for the SQLite database and image cache          |
| `DB_NAME`                | `db.db`            | Database filename                                          |
| `PORT`                   | `8080`             | HTTP port inside the container                             |
| `CACHE_TTL`              | `168h`             | Movie metadata cache lifetime                              |
| `IMAGE_CACHE_TTL`        | `720h`             | Image cache lifetime                                       |
| `IMAGE_CLEANUP_INTERVAL` | `48h`              | How often expired images are cleaned up                    |
| `SESSION_EXPIRY`         | `24h`              | Login session lifetime                                     |
| `HTTPS`                  | `false`            | Use secure session cookies; enable when serving over HTTPS |

For an internet-facing deployment, put Gowatch behind an HTTPS reverse proxy and set `HTTPS=true`.

When running the binary directly, use environment variables or a YAML config file (`./config.yaml` by default, or `--config /path/to/config.yaml`). YAML keys are the lowercase versions of the variables above. Explicit CLI flags override environment variables, which override the config file and built-in defaults. The binary does not load `.env` itself.

## Development

Built with Go, Templ, HTMX, Tailwind CSS, and SQLite.

Install Go 1.27, [Task](https://taskfile.dev/docs/installation), and curl. Make sure your Go binary directory (`$(go env GOPATH)/bin` by default) is on `PATH`.

```bash
git clone https://github.com/marcosalvi-01/gowatch.git
cd gowatch
task setup
```

Create `.env` with your Seerr settings and a writable local data directory:

```env
SEERR_BASE_URL=https://seerr.example.com
SEERR_API_KEY=your_seerr_api_key
DB_PATH=./tmp/data
```

```bash
task dev
```

Task loads `.env` automatically. Open the hot-reload proxy at [localhost:7331](http://localhost:7331); the application itself runs on [localhost:8080](http://localhost:8080).

| Command      | Purpose                                     |
| ------------ | ------------------------------------------- |
| `task gen`   | Generate assets, SQL queries, and templates |
| `task build` | Build the application to `tmp/gowatch`      |
| `task test`  | Run tests                                   |
| `task check` | Check formatting, vet, lint, and tests      |

## License

Gowatch is licensed under the [GNU Affero General Public License v3.0 or later](LICENSE) (`AGPL-3.0-or-later`).
