import logging
import signal
import time

from django.conf import settings
from django.core.management.base import BaseCommand

from apps.agents.services import run_worker_tick
from apps.search_console.services import run_scheduled_sync
from apps.workflows.worker import run_workflow_tick


logger = logging.getLogger(__name__)


class Command(BaseCommand):
    help = "Worker dos agentes de escrita: processa jobs e etapas de fluxos vencidos."

    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true", help="Executa uma passada e sai")
        parser.add_argument("--interval", type=int, default=settings.AGENTS_WORKER_POLL_SECONDS)

    def handle(self, *args, once: bool = False, interval: int = 15, **options):
        self._stop = False
        signal.signal(signal.SIGTERM, self._request_stop)
        signal.signal(signal.SIGINT, self._request_stop)

        self.stdout.write(f"agents worker started (interval={interval}s)")
        while not self._stop:
            processed = run_worker_tick()
            if processed:
                self.stdout.write(f"processed {processed} job(s)")
            try:
                if run_scheduled_sync():
                    self.stdout.write("synced Search Console")
            except Exception:  # o Search Console nunca derruba o worker
                logger.exception("search console sync crashed")
            if run_workflow_tick():
                self.stdout.write("processed 1 workflow step")
            if once:
                break
            for _ in range(interval):
                if self._stop:
                    break
                time.sleep(1)
        self.stdout.write("agents worker stopped")

    def _request_stop(self, *_):
        self._stop = True
