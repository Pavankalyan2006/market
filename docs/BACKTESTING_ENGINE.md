# Backtesting engine

The engine lives in `app/market/backtest.py`. Its endpoints are `POST /v1/backtests` and `POST /v1/backtests/robustness`.

## Strategies

- sma_cross
- rsi_reversion
- macd_momentum
- breakout
- trend_following
- relative_strength_rotation: holds the top N stocks in the universe, rebalances every 21 sessions, and applies a liquidity floor.

## Execution

- A signal is generated at a session's close and filled at the **next session's open**. A test checks that there is no lookahead.
- Long only, no leverage, whole shares.

## Costs

Indian delivery costs are applied to every trade:

| Charge | Rate |
|---|---|
| STT | 0.1% on buys and sells |
| Stamp duty | 0.015%, on buys only |
| NSE exchange fee | 0.00297% |
| SEBI fee | ₹10 per crore |
| Brokerage | 0.03%, capped at ₹20 |
| GST | 18% on brokerage and fees |
| Slippage | configurable, in basis points |

## Metrics

- Returns: CAGR, monthly and yearly returns
- Risk-adjusted: Sharpe, Sortino, Calmar
- Risk: volatility, max drawdown
- Trades: win rate, profit factor, average win and loss, holding period
- Activity: exposure, turnover
- Curves: equity, drawdown and NIFTY 50

## Robustness test

- Parameters are chosen on the first 60% of the data, then tested on the remaining 40%.
- It reports the out-of-sample Sharpe across the whole parameter grid.
- It also reruns at 0.5×, 1×, 2× and 3× costs to show cost sensitivity.

## Limitations

Every result is returned with these:
- The results are simulated.
- Survivorship bias: the universe is today's constituents.
- Corporate actions are only as good as the provider's price adjustment.
- There is no market impact model.
- Taxes are not modelled.

## Example on live data

trend_following 20/100 on RELIANCE, 2021-11-29 to 2026-11-27:

| | Return |
|---|---|
| Strategy | **−29.4%** |
| NIFTY 50 | **+50.2%** |

- Max drawdown: −38.1%
- Trades: 22
- Costs: ₹36,583

Results like this are shown as they are.

Backtests never connect to a broker, and no strategy is deployed automatically.
