export const mean = (xs) => xs.reduce((sum, x) => sum + x, 0) / xs.length;
// Sample standard deviation (n - 1).
export const std = (xs) => Math.sqrt(xs.reduce((sum, x) => sum + (x - mean(xs)) ** 2, 0) / (xs.length - 1));
export const summary = (xs) => ({ n: xs.length, mean: mean(xs), std: std(xs), min: Math.min(...xs), max: Math.max(...xs) });
