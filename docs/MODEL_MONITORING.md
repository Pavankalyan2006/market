# Model monitoring

`GET /v1/models/health?source=live|replay` groups resolved forecasts by model and horizon. Each group reports:
- the number of resolved forecasts (n)
- mean absolute error (MAE), alongside the benchmark's MAE
- 80% band coverage
- direction accuracy, only once there are at least 30 directional calls, together with the number of calls
- the number of symbols covered

The response also gives the number of forecasts still open.

**Status rules:**
- **degraded**: error is more than 5% worse than the benchmark
- **miscalibrated**: fewer than 70% of outcomes fell inside the 80% band
- **insufficient_data**: fewer than 30 resolved forecasts

The Quant Lab screen shows these flags. Poor performance is not hidden: today the trend perspective shows as degraded at 5, 20 and 60 sessions.
