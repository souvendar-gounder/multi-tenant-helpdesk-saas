export class TokenBucket {
  private tokens: number;
  private lastRefillAt: number;

  constructor(
    private readonly capacity: number,
    private readonly refillPerMillisecond: number,
  ) {
    this.tokens = capacity;
    this.lastRefillAt = Date.now();
  }

  tryConsume(cost = 1): boolean {
    const now = Date.now();
    const elapsed = now - this.lastRefillAt;

    this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.refillPerMillisecond);
    this.lastRefillAt = now;

    if (this.tokens < cost) {
      return false;
    }

    this.tokens -= cost;

    return true;
  }
}
