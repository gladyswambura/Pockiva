from celery import Celery
from celery.schedules import crontab

from app.core.config import settings

celery_app = Celery(
    "pockiva",
    broker=settings.redis_url,
    backend=settings.redis_url,
    include=[
        "app.workers.notifications",
        "app.workers.dunning",
        "app.workers.integrity",
        "app.workers.rollover",
    ],
)

celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    timezone="Africa/Nairobi",
    enable_utc=True,
    task_acks_late=True,
    worker_prefetch_multiplier=1,
)

celery_app.conf.beat_schedule = {
    # Nightly integrity check at 02:00 EAT
    "nightly-integrity": {
        "task": "app.workers.integrity.check_ledger_invariant",
        "schedule": crontab(hour=2, minute=0),
    },
    # Subscription dunning: check expired subs every hour
    "dunning-hourly": {
        "task": "app.workers.dunning.process_expired_subscriptions",
        "schedule": crontab(minute=5),
    },
    # Check hourly and send at 08:00 on the user's first local day of month.
    "payday-reminder": {
        "task": "app.workers.notifications.send_payday_reminders",
        "schedule": crontab(minute=0),
    },
    "monthly-envelope-rollover": {
        "task": "app.workers.rollover.apply_monthly_envelope_rollovers",
        # Check each user's local month boundary; the service is idempotent.
        "schedule": crontab(minute=0),
    },
    # Daily nudges are filtered by each user's local hour.
    "low-envelope-nudge": {
        "task": "app.workers.notifications.send_low_envelope_nudges",
        "schedule": crontab(minute=0),
    },
    "loan-due-reminder": {
        "task": "app.workers.notifications.send_loan_due_reminders",
        "schedule": crontab(minute=0),
    },
    "savings-lock-ending": {
        "task": "app.workers.notifications.send_savings_lock_reminders",
        "schedule": crontab(minute=0),
    },
    "sub-renewal-reminder": {
        "task": "app.workers.notifications.send_renewal_reminders",
        "schedule": crontab(minute=0),
    },
}
