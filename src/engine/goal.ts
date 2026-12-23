// آیا هدف ماهانه شدنی است؟ شبیه‌سازی کل سرمایه: بخش اصلی از ماه‌های واقعی گذشته کمیته، بخش پرریسک از نتیجه شبیه‌سازی همان آپشن‌ها.
import { rng } from "./allocate"; import { quantile } from "./math";
export type Goal = { goal: number; n: number; p: number; pLoss10: number; pNeg: number; median: number; good: number; bad: number; wildNeed: number; year: number };
export function goalSim(core: number[], wild: number[][], w: number, goal: number, N = 6000): Goal | null {
  if (core.length < 20) return null; const u = rng(21), X: number[] = []; for (let i = 0; i < N; i++) { const b = core[Math.floor(u() * core.length)]; let r = 0; for (const q of wild) r += q[Math.floor(u() * q.length)] / wild.length; X.push((1 - w) * b + (wild.length ? w * r : 0)); }
  const m = quantile(core, 0.5)!, f = (g: (x: number) => boolean) => X.filter(g).length / N; return { goal, n: Math.floor(core.length / 4.2), p: f((x) => x >= goal), pLoss10: f((x) => x <= -0.1), pNeg: f((x) => x < 0), median: quantile(X, 0.5)!, good: quantile(X, 0.9)!, bad: quantile(X, 0.1)!, wildNeed: w > 0 ? (goal - (1 - w) * m) / w : Infinity, year: (1 + goal) ** 12 };
}
