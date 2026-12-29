"""Which data a request sees: the real public records, or the synthetic test set.

A request may ask for one with the header `X-Dataset: real` or `X-Dataset: synthetic` (or `?dataset=`,
for the alert stream, because browsers cannot add headers there). With neither, DATASET decides.

If the real records cannot be loaded, the synthetic set answers instead and every reply says so, in
the `X-Dataset-Used` and `X-Dataset-Fallback` headers and in GET /api/health.
"""
from __future__ import annotations

import logging
import threading
import time

from db import REAL, Store, dataset_name

LOGGER = logging.getLogger(__name__)
SYNTHETIC = "synthetic"
RETRY_SECONDS = 30.0


class DatasetHub:
    """Loads each dataset once, on first use. `store` is the app's main store."""

    def __init__(self, store: Store | None = None) -> None:
        self._lock = threading.RLock()
        self._real: Store | None = None
        self._synthetic: Store | None = None
        self._failed: tuple[float, str] | None = None
        self.default = SYNTHETIC
        if store is not None:
            if store.is_real:
                self._real, self.default = store, REAL
            else:
                self._synthetic = store
        elif dataset_name() == REAL:
            self.default = REAL
            self.pick(REAL)
        else:
            self._synthetic = Store()

    def synthetic(self) -> Store:
        with self._lock:
            if self._synthetic is None:
                self._synthetic = Store("demo600" if dataset_name() == REAL else None)
            return self._synthetic

    def pick(self, wanted: str | None = None) -> tuple[Store, str]:
        """(store, reason). The reason is empty unless synthetic data had to stand in for real data."""
        name = (wanted or self.default).strip().lower()
        if name != REAL:
            return self.synthetic(), ""
        with self._lock:
            if self._real is not None:
                return self._real, ""
            if self._failed is None or time.monotonic() - self._failed[0] > RETRY_SECONDS:
                try:
                    self._real = Store(REAL)
                    self._failed = None
                    return self._real, ""
                except Exception as error:   # any failure must still leave a working site
                    LOGGER.exception("The real dataset failed to load; using synthetic data")
                    self._failed = (time.monotonic(), f"The real data could not be loaded ({type(error).__name__}).")
            return self.synthetic(), self._failed[1]

    @property
    def main(self) -> Store:
        return self.pick()[0]
