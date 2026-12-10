"""The Home page's Mac side (bb4/home/system.py): Wi-Fi, Bluetooth and the battery from
system_profiler, networksetup and pmset. The samples follow the shape those tools print; they
were written from their documented output, not recorded on a Mac here."""

import asyncio

from bb4.home import system
from bb4.home.system import (
    Battery, parse_airport, parse_airport_network, parse_bluetooth, parse_hardware_ports, parse_pmset,
    signal_percent,
)

AIRPORT = """Wi-Fi:

      Software Versions:
          CoreWLAN: 16.0 (1657)
          CoreWLANKit: 16.0 (1657)
      Interfaces:
        en0:
          Card Type: Wi-Fi  (0x14E4, 0x4387)
          Firmware Version: wl0: Oct 12 2023 18:52:23 version 20.10.965.13.8.7.161 FWID 01-6fd3cbae
          MAC Address: a0:b1:c2:d3:e4:f5
          Locale: ETSI
          Country Code: DE
          Supported PHY Modes: 802.11 a/b/g/n/ac/ax
          Wake On Wireless: Supported
          AirDrop: Supported
          Status: Connected
          Current Network Information:
            Home Net 5G:
              PHY Mode: 802.11ax
              Channel: 36 (5GHz, 80MHz)
              Country Code: DE
              Network Type: Infrastructure
              Security: WPA2 Personal
              Signal / Noise: -58 dBm / -94 dBm
              Transmit Rate: 1200
              MCS Index: 11
          Other Local Wi-Fi Networks:
            Neighbour:
              PHY Mode: 802.11ac
              Signal / Noise: -80 dBm / -94 dBm
        awdl0:
          MAC Address: 12:34:56:78:9a:bc
          Supported Channels: 6 (2GHz, 20MHz)
"""
REDACTED = AIRPORT.replace("            Home Net 5G:", "            <redacted>:")
OFF = AIRPORT.replace("Status: Connected", "Status: Off").split("Current Network")[0]
NO_WIFI = "Wi-Fi:\n\n      Software Versions:\n          CoreWLAN: 16.0 (1657)\n"

PORTS = """
Hardware Port: Ethernet
Device: en5
Ethernet Address: 00:11:22:33:44:55

Hardware Port: Wi-Fi
Device: en0
Ethernet Address: a0:b1:c2:d3:e4:f5

Hardware Port: Thunderbolt Bridge
Device: bridge0
Ethernet Address: N/A

VLAN Configurations
===================
"""

BLUETOOTH_14 = """Bluetooth:

      Bluetooth Controller:
          Address: AA:BB:CC:DD:EE:FF
          State: On
          Chipset: BCM_4387
          Discoverable: Off
          Transport: PCIe
      Connected:
          AirPods Pro:
              Address: 11:22:33:44:55:66
"""
BLUETOOTH_11 = """Bluetooth:

      Apple Bluetooth Software Version: 8.0.5d7
      Hardware, Features, and Settings:
          Address: AA-BB-CC-DD-EE-FF
          Bluetooth Power: Off
"""

PMSET = {
    "charging": "Now drawing from 'AC Power'\n -InternalBattery-0 (id=4653155)\t64%; charging; 1:12 remaining present: true\n",
    "discharging": "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=4653155)\t72%; discharging; 5:12 remaining present: true\n",
    "charged": "Now drawing from 'AC Power'\n -InternalBattery-0 (id=4653155)\t100%; charged; 0:00 remaining present: true\n",
    "held": "Now drawing from 'AC Power'\n -InternalBattery-0 (id=4653155)\t80%; AC attached; not charging present: true\n",
    "desktop": "Now drawing from 'AC Power'\n",
}


def test_wifi_connected_with_name_and_signal():
    w = parse_airport(AIRPORT)
    assert (w.connected, w.name, w.signal) == (True, "Home Net 5G", 84)


def test_wifi_name_hidden_by_macos_is_none_not_a_fake_name():
    w = parse_airport(REDACTED)
    assert (w.connected, w.name, w.signal) == (True, None, 84)


def test_wifi_off_and_no_adapter():
    assert parse_airport(OFF) == system.Wifi(connected=False, name=None, signal=None)
    assert parse_airport(NO_WIFI) is None
    assert parse_airport("") is None


def test_networksetup_answers():
    assert parse_airport_network("Current Wi-Fi Network: Home Net 5G\n") == "Home Net 5G"
    assert parse_airport_network("You are not associated with an AirPort network.\n") is None
    assert parse_hardware_ports(PORTS) == [("Ethernet", "en5"), ("Wi-Fi", "en0"), ("Thunderbolt Bridge", "bridge0")]


def test_signal_percent():
    assert [signal_percent(d) for d in (-40, -50, -58, -75, -100, -110)] == [100, 100, 84, 50, 0, 0]


def test_bluetooth_new_and_old_wording():
    assert parse_bluetooth(BLUETOOTH_14) is True
    assert parse_bluetooth(BLUETOOTH_11) is False
    assert parse_bluetooth("") is None


def test_battery_from_pmset():
    assert parse_pmset(PMSET["charging"]) == Battery(present=True, level=0.64, charging=True)
    assert parse_pmset(PMSET["discharging"]) == Battery(present=True, level=0.72, charging=False)
    assert parse_pmset(PMSET["charged"]) == Battery(present=True, level=1.0, charging=False)
    assert parse_pmset(PMSET["held"]) == Battery(present=True, level=0.8, charging=False)
    assert parse_pmset(PMSET["desktop"]) == Battery(present=False, level=None, charging=False)
    assert parse_pmset("") is None


def test_mac_commands_are_used_on_a_mac(monkeypatch):
    monkeypatch.setattr(system.platforms.sys, "platform", "darwin")
    asked = []

    def fake(args, timeout=8):
        asked.append(args[:2])
        return {"system_profiler": REDACTED if args[1] == "SPAirPortDataType" else BLUETOOTH_14,
                "networksetup": PORTS if args[1] == "-listallhardwareports" else "Current Wi-Fi Network: Home\n",
                "pmset": PMSET["discharging"]}[args[0]]

    monkeypatch.setattr(system, "_out", fake)
    assert system.wifi() == system.Wifi(connected=True, name="Home", signal=84)
    assert ["networksetup", "-getairportnetwork"] in asked
    assert system.battery().level == 0.72
    assert asyncio.run(system.bluetooth_on()) is True


def test_nothing_is_asked_on_linux(monkeypatch):
    monkeypatch.setattr(system.platforms.sys, "platform", "linux")
    monkeypatch.setattr(system, "_out", lambda *a, **k: (_ for _ in ()).throw(AssertionError("asked")))
    assert system.wifi() is None and system.battery() is None
