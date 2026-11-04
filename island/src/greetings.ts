// What BB says when BB4 starts (hello) and before the PC sleeps or shuts down (goodbye): short,
// warm, never the same twice in a row.
import type { PowerAction } from "./bridge";

export interface Line {
  title: string; // shown large in the peek
  sub: string;   // shown under it
}

const GOODBYES: Record<PowerAction, Line[]> = {
  shutdown: [
    { title: "Bye for now!", sub: "Thanks for today. See you soon!" },
    { title: "Good work today!", sub: "Rest well, I'll be here tomorrow." },
    { title: "See you soon!", sub: "Take good care of yourself." },
  ],
  restart: [
    { title: "Be right back!", sub: "Restarting. See you in a moment." },
    { title: "Quick refresh!", sub: "I'll be back before you know it." },
  ],
  sleep: [
    { title: "Sweet dreams!", sub: "I'll be right here when you're back." },
    { title: "Little nap time!", sub: "See you soon." },
  ],
  hibernate: [
    { title: "Deep sleep time!", sub: "Everything stays just as it is. See you soon!" },
    { title: "Resting up!", sub: "I'll keep your place. Bye for now!" },
  ],
};

export const POWER_LABELS: Record<PowerAction, string> = {
  sleep: "Sleep",
  hibernate: "Hibernate",
  restart: "Restart",
  shutdown: "Shut down",
};

let lastPick = "";
function pick(lines: Line[], random: () => number): Line {
  const choices = lines.length > 1 ? lines.filter(l => l.title !== lastPick) : lines;
  const line = choices[Math.floor(random() * choices.length)];
  lastPick = line.title;
  return line;
}

export function goodbye(action: PowerAction, random: () => number = Math.random): Line {
  return pick(GOODBYES[action], random);
}

/** A hello that fits the time of day. */
export function hello(now: Date, random: () => number = Math.random): Line {
  const h = now.getHours();
  const lines: Line[] =
    h >= 5 && h < 12
      ? [{ title: "Good morning!", sub: "How are you doing today?" }, { title: "Morning!", sub: "Ready for a great day?" }]
      : h >= 12 && h < 17
        ? [{ title: "Good afternoon!", sub: "How's your day going?" }, { title: "Hi again!", sub: "Hope your day is going well." }]
        : h >= 17 && h < 22
          ? [{ title: "Good evening!", sub: "Nice to see you. How was your day?" }, { title: "Hey there!", sub: "How are you doing tonight?" }]
          : [{ title: "Hello, night owl!", sub: "How are you doing?" }, { title: "Hi!", sub: "Up late? I'm here if you need me." }];
  return pick(lines, random);
}

/** After sleep or hibernation: welcome back, with the time of day's question. */
export function welcomeBack(now: Date, random: () => number = Math.random): Line {
  return { title: "Welcome back!", sub: hello(now, random).sub };
}

/** Said out loud: both parts as one sentence. */
export const spoken = (line: Line) => `${line.title} ${line.sub}`;

/** How long BB takes to say goodbye before the PC goes: at least this, at most WAIT_MAX_MS. */
export const GOODBYE_MS = 2200;
export const GOODBYE_MAX_MS = 5000;
