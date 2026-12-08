import { COPY } from '../config/copy';
import type { AudioManager } from '../core/AudioManager';
import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import type { LeaderboardService, ScoreEntry } from '../services/LeaderboardService';
import { formatTime } from './HUD';

export interface ModalActions {
  onStartGame: () => void;
  onNewRun: () => void;
  onContinueExploring?: () => void;
}

export class Modals {
  private welcomeModal = document.getElementById('welcome-modal')!;
  private victoryModal = document.getElementById('victory-modal')!;
  private modalBadge = document.getElementById('modal-badge')!;
  private modalTitle = document.getElementById('modal-title')!;
  private finalScoreEl = document.getElementById('final-score-display')!;
  private finalTimeEl = document.getElementById('final-time-display')!;
  private nameInput = document.getElementById('player-name-input') as HTMLInputElement;
  private saveBtn = document.getElementById('btn-save-score') as HTMLButtonElement;
  private saveFeedback = document.getElementById('save-feedback')!;
  private leaderboardList = document.getElementById('leaderboard-list')!;

  constructor(
    private state: GameState,
    private leaderboard: LeaderboardService,
    private audio: AudioManager,
    private events: EventBus,
    private actions: ModalActions
  ) {
    this.hydrateStaticCopy();
    this.bindControls();
    this.bindEvents();
  }

  private hydrateStaticCopy(): void {
    document.getElementById('welcome-title')!.textContent = COPY.welcome.title;
    document.getElementById('welcome-subtitle')!.textContent = COPY.welcome.subtitle;
    document.getElementById('btn-start-game')!.textContent = COPY.welcome.startButton;
    document.getElementById('welcome-rotate-text')!.textContent = COPY.welcome.rotateHint;
    document.getElementById('welcome-signature')!.textContent = COPY.signature;
    this.modalTitle.textContent = COPY.modals.title;
  }

  private bindEvents(): void {
    this.events.on('mission:completed', () => {
      void this.openLeaderboard(true);
    });
  }

  private bindControls(): void {
    document.getElementById('btn-start-game')?.addEventListener('click', () => {
      this.welcomeModal.classList.add('hidden');
      this.audio.unlock();
      this.audio.playTone(440, 'triangle', 0.16, 0.13);
      this.actions.onStartGame();
    });

    document.getElementById('btn-open-leaderboard')?.addEventListener('click', () => {
      void this.openLeaderboard(this.state.missionCompleted);
    });

    document.getElementById('btn-close-victory')?.addEventListener('click', () => {
      this.closeLeaderboard();
      this.actions.onContinueExploring?.();
    });

    document.getElementById('btn-new-run')?.addEventListener('click', () => {
      this.closeLeaderboard();
      this.resetSaveUI();
      this.actions.onNewRun();
    });

    this.saveBtn.addEventListener('click', () => {
      void this.handleSaveScore();
    });

    this.nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void this.handleSaveScore();
      }
    });
  }

  resetSaveUI(): void {
    this.saveBtn.disabled = false;
    this.saveBtn.classList.remove('opacity-50');
    this.saveFeedback.classList.add('hidden');
  }

  async openLeaderboard(isVictory: boolean): Promise<void> {
    this.modalBadge.textContent = isVictory ? COPY.modals.victoryBadge : COPY.modals.leaderboardBadge;
    this.finalScoreEl.textContent = String(this.state.score);
    this.finalTimeEl.textContent = formatTime(this.state.elapsedTime);

    this.victoryModal.classList.remove('hidden');
    this.victoryModal.classList.add('flex');

    if (this.state.scoreSavedForRun) {
      this.saveBtn.disabled = true;
      this.saveBtn.classList.add('opacity-50');
    } else {
      this.saveBtn.disabled = false;
      this.saveBtn.classList.remove('opacity-50');
    }

    const scores = await this.leaderboard.fetchScores();
    this.renderScores(scores);
  }

  closeLeaderboard(): void {
    this.victoryModal.classList.add('hidden');
    this.victoryModal.classList.remove('flex');
  }

  private async handleSaveScore(): Promise<void> {
    if (this.state.scoreSavedForRun) return;
    this.saveBtn.disabled = true;
    this.saveBtn.classList.add('opacity-50');
    this.saveFeedback.textContent = COPY.modals.savingFeedback;
    this.saveFeedback.classList.remove('hidden');

    const { scores, synced } = await this.leaderboard.submitScore(this.nameInput.value, this.state.score);
    this.state.scoreSavedForRun = true;
    this.renderScores(scores);

    this.saveFeedback.textContent = synced ? COPY.modals.savedFeedback : COPY.modals.saveErrorFallback;
    this.audio.playTone(660, 'triangle', 0.2, 0.14);
  }

  private renderScores(list: ScoreEntry[]): void {
    this.leaderboardList.innerHTML = '';
    list.forEach((entry, idx) => {
      const row = document.createElement('div');
      row.className = 'flex items-center justify-between py-2 px-2';

      const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;

      const left = document.createElement('div');
      left.className = 'flex items-center gap-2 font-medium text-slate-200';
      const rankSpan = document.createElement('span');
      rankSpan.className = 'w-6 text-xs font-tech text-slate-400';
      rankSpan.textContent = medal;
      const nameSpan = document.createElement('span');
      nameSpan.textContent = entry.name;
      left.append(rankSpan, nameSpan);

      const scoreSpan = document.createElement('span');
      scoreSpan.className = 'font-tech font-bold text-amber-400 text-xs sm:text-sm';
      scoreSpan.textContent = `${entry.score} pts`;

      row.append(left, scoreSpan);
      this.leaderboardList.appendChild(row);
    });
  }
}
