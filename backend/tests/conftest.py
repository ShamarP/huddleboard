import os

# Must be set before app.api is imported anywhere: the lifespan refresh
# scheduler reads this at import time. Tests never want background network
# syncs against the real data directory.
os.environ.setdefault("HUDDLEBOARD_DISABLE_REFRESH", "1")
