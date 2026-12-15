"""Pipeline logging to backend/data_pipeline/outputs/logs/."""

from __future__ import annotations

import logging
from datetime import datetime

from shared_utils.config_loader import get_logs_dir


def setup_pipeline_logger(name: str) -> logging.Logger:
    """Return a logger that writes timestamped output to the pipeline logs directory."""
    logger = logging.getLogger(name)
    if logger.handlers:
        return logger

    logger.setLevel(logging.INFO)
    log_file = get_logs_dir() / f"{name}_{datetime.now():%Y%m%d_%H%M%S}.log"

    file_handler = logging.FileHandler(log_file, encoding="utf-8")
    file_handler.setFormatter(
        logging.Formatter("%(asctime)s [%(levelname)s] %(message)s")
    )
    logger.addHandler(file_handler)

    stream_handler = logging.StreamHandler()
    stream_handler.setFormatter(logging.Formatter("%(message)s"))
    logger.addHandler(stream_handler)

    logger.info("Logging to %s", log_file)
    return logger
