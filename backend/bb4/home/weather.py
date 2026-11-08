"""Weather for the island's Home page from Open-Meteo (open-meteo.com): free, no account or key.
Only the city name (to find it) and then its coordinates are sent."""

from dataclasses import dataclass

import httpx

from bb4.web.base import USER_AGENT

_GEO = "https://geocoding-api.open-meteo.com/v1/search"
_FORECAST = "https://api.open-meteo.com/v1/forecast"

# WMO weather codes (what Open-Meteo reports) -> words and an icon name for the island
_CODES = [
    ((0,), "Clear", "clear"),
    ((1,), "Mostly clear", "partly"),
    ((2,), "Partly cloudy", "partly"),
    ((3,), "Cloudy", "cloudy"),
    ((45, 48), "Fog", "fog"),
    ((51, 53, 55, 56, 57), "Drizzle", "rain"),
    ((61, 63, 65, 66, 67, 80, 81, 82), "Rain", "rain"),
    ((71, 73, 75, 77, 85, 86), "Snow", "snow"),
    ((95, 96, 99), "Thunderstorm", "storm"),
]


def describe(code: int) -> tuple[str, str]:
    for codes, words, icon in _CODES:
        if code in codes:
            return words, icon
    return "Unknown", "cloudy"


class WeatherError(Exception):
    """Open-Meteo couldn't be reached, or the city wasn't found."""


@dataclass(frozen=True)
class Place:
    name: str
    country: str
    latitude: float
    longitude: float


@dataclass(frozen=True)
class Weather:
    place: str        # "Lisbon, Portugal"
    temperature: float  # °C
    summary: str      # "Partly cloudy"
    icon: str         # clear | partly | cloudy | fog | rain | snow | storm
    is_day: bool
    high: float | None
    low: float | None


class OpenMeteoClient:
    def __init__(self, transport: httpx.BaseTransport | None = None, timeout: float = 8.0):
        self._transport = transport
        self._timeout = timeout

    def _get(self, url: str, params: dict) -> dict:
        try:
            with httpx.Client(timeout=self._timeout, transport=self._transport,
                              headers={"User-Agent": USER_AGENT}, follow_redirects=False) as client:
                r = client.get(url, params=params)
                r.raise_for_status()
                return r.json()
        except httpx.HTTPError:
            raise WeatherError("Couldn't reach open-meteo.com") from None
        except ValueError:
            raise WeatherError("open-meteo.com sent a reply BB4 couldn't read") from None

    def find(self, city: str) -> Place:
        hits = self._get(_GEO, {"name": city, "count": 1, "language": "en", "format": "json"}).get("results") or []
        if not hits:
            raise WeatherError(f"Couldn't find a place called {city!r}")
        h = hits[0]
        return Place(h.get("name", city), h.get("country", ""), float(h["latitude"]), float(h["longitude"]))

    def now(self, place: Place) -> Weather:
        data = self._get(_FORECAST, {
            "latitude": place.latitude, "longitude": place.longitude,
            "current": "temperature_2m,weather_code,is_day",
            "daily": "temperature_2m_max,temperature_2m_min", "forecast_days": 1, "timezone": "auto",
        })
        try:
            current = data["current"]
            daily = data.get("daily") or {}
            words, icon = describe(int(current["weather_code"]))
            first = lambda key: (daily.get(key) or [None])[0]  # noqa: E731
            return Weather(
                place=", ".join(p for p in (place.name, place.country) if p),
                temperature=float(current["temperature_2m"]), summary=words, icon=icon,
                is_day=bool(current.get("is_day", 1)), high=first("temperature_2m_max"), low=first("temperature_2m_min"),
            )
        except (KeyError, TypeError, ValueError):
            raise WeatherError("open-meteo.com sent a reply BB4 couldn't read") from None
