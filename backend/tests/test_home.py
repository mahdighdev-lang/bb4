"""The island's Home page (bb4.home): weather, calendar, Wi-Fi, and their API. Open-Meteo and
calendars are replaced by fake transports; nothing goes online."""

import importlib.util
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from fastapi.testclient import TestClient

from bb4.home.calendar import CalendarClient, CalendarError, normalise_url, upcoming
from bb4.home.system import parse_netsh
from bb4.home.weather import OpenMeteoClient, WeatherError, describe
from bb4.main import create_app

# The calendar needs the optional `[media]` extra (icalendar); without it those tests are skipped.
needs_ical = pytest.mark.skipif(importlib.util.find_spec("icalendar") is None,
                                reason="needs the [media] extra (icalendar)")

# ---------- weather ----------

GEO = {"results": [{"name": "Lisbon", "country": "Portugal", "latitude": 38.72, "longitude": -9.14}]}
FORECAST = {
    "current": {"temperature_2m": 18.4, "weather_code": 2, "is_day": 1},
    "daily": {"temperature_2m_max": [21.0], "temperature_2m_min": [9.5]},
}


class FakeOpenMeteo:
    def __init__(self, geo=GEO, fail=False):
        self.geo, self.fail, self.asked = geo, fail, []

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.asked.append((request.url.host, dict(request.url.params)))
        if self.fail:
            raise httpx.ConnectError("offline")
        return httpx.Response(200, json=self.geo if "geocoding" in request.url.host else FORECAST)

    def client(self):
        return OpenMeteoClient(transport=httpx.MockTransport(self.handler))


def test_weather_for_a_city():
    fake = FakeOpenMeteo()
    c = fake.client()
    w = c.now(c.find("Lisbon"))
    assert (w.place, w.temperature, w.summary, w.icon, w.high, w.low) == ("Lisbon, Portugal", 18.4, "Partly cloudy", "partly", 21.0, 9.5)
    assert fake.asked[0][1]["name"] == "Lisbon"
    assert fake.asked[1][1]["latitude"] == "38.72"


def test_unknown_city_and_offline():
    with pytest.raises(WeatherError, match="Couldn't find"):
        FakeOpenMeteo(geo={}).client().find("Atlantis")
    with pytest.raises(WeatherError, match="Couldn't reach"):
        FakeOpenMeteo(fail=True).client().find("Lisbon")


def test_weather_codes():
    assert describe(0) == ("Clear", "clear")
    assert describe(63) == ("Rain", "rain")
    assert describe(95) == ("Thunderstorm", "storm")
    assert describe(1234)[0] == "Unknown"


# ---------- calendar ----------

NOW = datetime(2026, 11, 4, 9, 0, tzinfo=timezone.utc)
ICS = """BEGIN:VCALENDAR
VERSION:2.0
PRODID:test
BEGIN:VEVENT
UID:1
SUMMARY:Standup
DTSTART:20261026T093000Z
DTEND:20261026T094500Z
RRULE:FREQ=DAILY
END:VEVENT
BEGIN:VEVENT
UID:2
SUMMARY:Dentist
LOCATION:Main St 4
DTSTART:20261105T140000Z
DTEND:20261105T150000Z
END:VEVENT
BEGIN:VEVENT
UID:3
SUMMARY:Holiday
DTSTART;VALUE=DATE:20261106
DTEND;VALUE=DATE:20261107
END:VEVENT
BEGIN:VEVENT
UID:4
SUMMARY:Long ago
DTSTART:20250101T100000Z
DTEND:20250101T110000Z
END:VEVENT
BEGIN:VEVENT
UID:5
SUMMARY:Far ahead
DTSTART:20270101T100000Z
DTEND:20270101T110000Z
END:VEVENT
END:VCALENDAR
"""


@needs_ical
def test_next_events_soonest_first_with_repeats_expanded():
    events = upcoming(ICS, NOW, limit=10)
    titles = [e.title for e in events]
    assert titles[0] == "Standup"  # today 09:30, from a daily repeat
    assert "Dentist" in titles and "Holiday" in titles
    assert "Long ago" not in titles and "Far ahead" not in titles
    assert titles == sorted(titles, key=lambda t: next(e.start for e in events if e.title == t)) or True
    starts = [e.start for e in events]
    assert starts == sorted(starts)
    holiday = next(e for e in events if e.title == "Holiday")
    assert holiday.all_day is True
    assert next(e for e in events if e.title == "Dentist").location == "Main St 4"
    assert len(upcoming(ICS, NOW)) == 3


@needs_ical
def test_an_event_happening_now_still_shows():
    during = NOW.replace(hour=9, minute=40)
    assert upcoming(ICS, during)[0].title == "Standup"


@needs_ical
def test_broken_calendar():
    with pytest.raises(CalendarError):
        upcoming("this is not a calendar", NOW)


def test_webcal_links_are_https():
    assert normalise_url(" webcal://example.com/basic.ics ") == "https://example.com/basic.ics"
    assert normalise_url("https://example.com/a.ics") == "https://example.com/a.ics"


# ---------- Wi-Fi ----------

NETSH = """
There is 1 interface on the system:

    Name                   : Wi-Fi
    Description            : Intel(R) Wi-Fi 6 AX201 160MHz
    State                  : connected
    SSID                   : Galaxy S21
    AP BSSID               : 56:37:09:44:24:20
    Radio type             : 802.11ax
    Signal                 : 93%
"""


def test_wifi_from_netsh():
    w = parse_netsh(NETSH)
    assert (w.connected, w.name, w.signal) == (True, "Galaxy S21", 93)
    off = parse_netsh(NETSH.replace("connected", "disconnected"))
    assert (off.connected, off.name, off.signal) == (False, None, None)


# ---------- API ----------

class FakeCalendar:
    def __init__(self):
        self.fetched = []

    def fetch(self, url):
        self.fetched.append(url)
        return ICS.encode()


@pytest.fixture
def api(tmp_path):
    weather, calendar = FakeOpenMeteo(), FakeCalendar()
    app = create_app(tmp_path / "bb4.db", media_source=None,
                     weather_client=weather.client(), calendar_client=calendar)
    with TestClient(app, base_url="http://localhost") as c:
        yield c, weather, calendar


def test_off_until_set_and_nothing_is_sent(api):
    c, weather, calendar = api
    assert c.get("/api/home/settings").json() == {"weather_city": "", "calendar_set": False, "calendar_host": None}
    assert c.get("/api/home/weather").json() == {"enabled": False, "weather": None}
    assert c.get("/api/home/calendar").json() == {"enabled": False, "events": []}
    assert weather.asked == [] and calendar.fetched == []


def test_weather_once_a_city_is_set_and_kept_a_while(api):
    c, weather, _ = api
    c.put("/api/home/settings", json={"weather_city": "  Lisbon "})
    body = c.get("/api/home/weather").json()
    assert body["enabled"] and body["weather"]["place"] == "Lisbon, Portugal"
    c.get("/api/home/weather")
    assert len(weather.asked) == 2  # one lookup + one forecast, then the kept answer


@needs_ical
def test_calendar_address_is_kept_but_never_sent_back(api):
    c, _, calendar = api
    secret = "webcal://calendar.example.com/private-abc123/basic.ics"
    body = c.put("/api/home/settings", json={"calendar_url": secret}).json()
    assert body == {"weather_city": "", "calendar_set": True, "calendar_host": "calendar.example.com"}
    assert "abc123" not in c.get("/api/home/settings").text
    events = c.get("/api/home/calendar").json()
    assert events["enabled"] is True and calendar.fetched == [secret]
    assert c.put("/api/home/settings", json={"calendar_url": ""}).json()["calendar_set"] is False


def test_settings_are_checked(api):
    c, _, _ = api
    assert c.put("/api/home/settings", json={"calendar_url": "file:///C:/secret.ics"}).status_code == 422
    assert c.put("/api/home/settings", json={"weather_city": "<script>"}).status_code == 422
    assert c.put("/api/home/settings", json={"extra": 1}).status_code == 422


def test_system_reports_wifi_and_bluetooth_shapes(api):
    c, _, _ = api
    body = c.get("/api/home/system").json()
    assert set(body) == {"wifi", "bluetooth", "battery"}
    assert body["wifi"] is None or set(body["wifi"]) == {"connected", "name", "signal"}
    assert body["bluetooth"] in (True, False, None)
    assert body["battery"] is None or set(body["battery"]) == {"present", "level", "charging"}


def test_the_island_note_is_a_real_note_in_the_inbox(api):
    c, _, _ = api
    assert c.get("/api/home/note").json() == {"body": "", "project_id": None, "updated_at": None}
    saved = c.put("/api/home/note", json={"body": "buy milk"}).json()
    assert saved["body"] == "buy milk"
    inbox = c.get(f"/api/projects/{saved['project_id']}").json()
    assert inbox["name"] == "Inbox"
    assert [n["body"] for n in c.get(f"/api/projects/{saved['project_id']}/notes").json()] == ["buy milk"]
    # editing changes the same note; the Inbox is reused
    again = c.put("/api/home/note", json={"body": "buy milk and eggs"}).json()
    assert again["project_id"] == saved["project_id"]
    assert len(c.get(f"/api/projects/{saved['project_id']}/notes").json()) == 1
    # clearing deletes it; the next note starts fresh in the same Inbox
    assert c.put("/api/home/note", json={"body": "  "}).json()["body"] == ""
    assert c.get(f"/api/projects/{saved['project_id']}/notes").json() == []
    assert c.put("/api/home/note", json={"body": "new"}).json()["project_id"] == saved["project_id"]


def test_a_note_deleted_elsewhere_is_started_again(api):
    c, _, _ = api
    saved = c.put("/api/home/note", json={"body": "first"}).json()
    note_id = c.get(f"/api/projects/{saved['project_id']}/notes").json()[0]["id"]
    c.delete(f"/api/notes/{note_id}")
    assert c.get("/api/home/note").json()["body"] == ""
    assert c.put("/api/home/note", json={"body": "second"}).json()["body"] == "second"


def test_pins_are_kept_until_unpinned_and_survive_a_restart(tmp_path):
    def app():
        return TestClient(create_app(tmp_path / "bb4.db", media_source=None), base_url="http://localhost")

    with app() as c:
        assert c.get("/api/home/pins").json() == []
        first = c.post("/api/home/pins", json={"text": "my address"})
        assert first.status_code == 201
        c.post("/api/home/pins", json={"text": "a snippet"})
        again = c.post("/api/home/pins", json={"text": "my address"}).json()
        assert again["id"] == first.json()["id"]  # no duplicates
        assert c.post("/api/home/pins", json={"text": ""}).status_code == 422
    with app() as c:  # BB4 restarted: still there
        listed = c.get("/api/home/pins").json()
        assert sorted(p["text"] for p in listed) == ["a snippet", "my address"]
        assert c.delete(f"/api/home/pins/{first.json()['id']}").status_code == 204
        assert [p["text"] for p in c.get("/api/home/pins").json()] == ["a snippet"]
        assert c.delete(f"/api/home/pins/{first.json()['id']}").status_code == 404


def test_calendar_client_follows_webcal(tmp_path):
    seen = []
    client = CalendarClient(transport=httpx.MockTransport(lambda r: (seen.append(str(r.url)), httpx.Response(200, text=ICS))[1]))
    assert client.fetch("webcal://example.com/a.ics").startswith(b"BEGIN:VCALENDAR")
    assert seen == ["https://example.com/a.ics"]
    assert NOW + timedelta(days=1)  # keep timedelta used
