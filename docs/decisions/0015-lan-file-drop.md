# 0015 — A phone listener on the local network for the island's Tray

**Status:** accepted

## Context
The island's Tray moves files between your phone and this PC. Cloud drop services and
pairing apps send the files (or at least their names) through someone else's server, and
need an account or an app on the phone. BB4's rule so far has been that its API only listens
on `127.0.0.1`, so a phone on the same Wi-Fi can't reach it at all.

## Decision
1. **A second, temporary listener, separate from BB4's API.** Turning on **Phone** in the
   Tray starts a tiny web app (`bb4/tray/lan.py`) on this PC's Wi-Fi address and a random
   port. BB4's API itself stays on `127.0.0.1`, unchanged.
2. **Only what the phone needs:** the page the phone opens, uploading a file to
   `Downloads\BB4` (4 GB at most, names cleaned for Windows, never overwriting), and
   downloading files you picked on the PC in the Tray. No other part of BB4 is reachable from it.
3. **A random 128-bit token in every path**, shown only in the QR code on the island. A wrong
   token or any other path gets a plain 404. No accounts, no pairing, no cookies.
4. **It stops by itself** after 10 minutes without use, when you press Stop, or when BB4 quits.
   It does not stop when the island closes (the plan first said so): you put the island away
   and pick up your phone, so that would cut the phone off mid-send. While it is on, a small
   phone shows at the pill's end.
5. **Plain HTTP** on the local network: no certificate the phone would warn about. The token
   keeps strangers out; someone able to watch your own Wi-Fi's traffic could read the files
   while they move, as with any unencrypted local transfer. That is said in the README.
6. **Quick Share** (Windows' own, if installed) is offered as the second way for Android phones.

## Consequences
- Windows Firewall asks once to allow BB4's Python on private networks. Without it, the
  phone can't connect; nothing else changes.
- Both devices must be on the same network (a phone's hotspot works too).
- The QR code is made locally with `segno` (pure Python, BSD), a new backend dependency.
