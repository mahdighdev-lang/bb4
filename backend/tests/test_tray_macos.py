"""The phone Tray's address on a Mac (bb4/tray/lan.py): route and ipconfig answers are samples in
the shape macOS prints; a VPN's tunnel must never be offered to the phone."""

from bb4.tray import lan
from bb4.tray.lan import is_tunnel, mac_candidates, parse_route

ROUTE = """   route to: default
destination: default
       mask: default
    gateway: 192.168.1.1
  interface: en0
      flags: <UP,GATEWAY,DONE,STATIC,PRCLONING,GLOBAL>
 recvpipe  sendpipe  ssthresh  rtt,msec    rttvar  hopcount      mtu     expire
       0         0         0         0         0         0      1500         0
"""
ROUTE_VPN = """   route to: default
destination: default
       mask: default
  interface: utun4
      flags: <UP,DONE,CLONING,STATIC,GLOBAL>
"""
PORTS = [("Ethernet", "en5"), ("Wi-Fi", "en0"), ("Thunderbolt Bridge", "bridge0")]


def test_parse_route():
    assert parse_route(ROUTE) == ("192.168.1.1", "en0")
    assert parse_route(ROUTE_VPN) == (None, "utun4")
    assert parse_route("route: writing to routing socket: not in table") == (None, None)


def test_tunnels_are_recognised():
    assert all(is_tunnel(d) for d in ("utun0", "utun4", "ipsec0", "ppp0", "wg0", "awdl0", "bridge0"))
    assert not any(is_tunnel(d) for d in ("en0", "en5", "en10"))


def test_wifi_comes_first_then_ethernet():
    found = {"en0": ("192.168.1.23", "192.168.1.1"), "en5": ("10.0.0.7", "10.0.0.1")}
    assert mac_candidates(PORTS, found, "en0") == ["192.168.1.23", "10.0.0.7"]


def test_a_vpn_holding_the_default_route_is_skipped():
    found = {"en0": ("192.168.1.23", "192.168.1.1"), "utun4": ("10.8.0.2", "10.8.0.1")}
    assert mac_candidates(PORTS, found, "utun4") == ["192.168.1.23"]


def test_an_interface_without_a_router_is_not_a_home_network():
    found = {"en0": ("169.254.3.4", None), "bridge0": ("169.254.9.9", None)}
    assert mac_candidates(PORTS, found, None) == []


def test_a_phone_hotspot_over_usb_counts_via_the_default_route():
    found = {"en7": ("172.20.10.2", "172.20.10.1")}
    assert mac_candidates(PORTS, found, "en7") == ["172.20.10.2"]


def test_lan_address_uses_the_mac_lookup(monkeypatch):
    import bb4.platforms as platforms

    monkeypatch.setattr(platforms.sys, "platform", "darwin")
    monkeypatch.setattr(lan, "_mac_lan", lambda: ["192.168.1.23"])
    monkeypatch.setattr(lan, "_windows_lan", lambda: (_ for _ in ()).throw(AssertionError("Windows lookup on a Mac")))
    assert lan.lan_address() == "192.168.1.23"
