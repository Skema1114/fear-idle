import { CommonModule } from '@angular/common';
import {
  Component,
  computed,
  HostListener,
  inject,
  isDevMode,
  OnDestroy,
  OnInit,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ClickUpgrade } from '../interfaces/ClickUpgrade';
import { PrestigeUpgrade } from '../interfaces/PrestigeUpgrade';
import { Toast } from '../interfaces/Toast';
import { Trophy } from '../interfaces/Trophy';
import { Upgrade } from '../interfaces/Upgrade';
import {
  TrophyCheckState,
  TrophyService,
} from '../services/trophy.service';
import { UpgradeService } from '../services/upgrade.service';
import { ModalComponent } from './modal.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule, ModalComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
})
export class AppComponent implements OnInit, OnDestroy {
  private upgradeService = inject(UpgradeService);
  private trophyService = inject(TrophyService);

  essence = signal(0);
  totalEssence = signal(0);

  upgradesList = signal<Upgrade[]>(this.upgradeService.getIdleUpgradesList());
  clickUpgradesList = signal<ClickUpgrade[]>(
    this.upgradeService.getClickUpgradesList()
  );
  prestigeUpgradesList = signal<PrestigeUpgrade[]>(
    this.upgradeService.getPrestigeUpgradesList()
  );
  trophiesList = signal<Trophy[]>(this.trophyService.getTrophiesList());

  numericPurchaseModes: number[] = [1, 10, 100, 1000];
  purchaseModes: (number | string)[] = [...this.numericPurchaseModes, 'max'];

  currentPurchaseMode = signal<number | string>(1);

  affordableAutoMap = computed<Map<string, boolean>>(() => {
    const mode = this.currentPurchaseMode();
    const essence = this.essence();
    const map = new Map<string, boolean>();
    for (const up of this.unlockedUpgrades()) {
      map.set(up.name, this.canAffordCost(up.cost, mode, essence));
    }
    return map;
  });

  affordableClickMap = computed<Map<string, boolean>>(() => {
    const mode = this.currentPurchaseMode();
    const essence = this.essence();
    const map = new Map<string, boolean>();
    for (const up of this.unlockedClickUpgrades()) {
      map.set(up.name, this.canAffordCost(up.cost, mode, essence));
    }
    return map;
  });

  private canAffordCost(
    baseCost: number,
    mode: number | string,
    essence: number
  ): boolean {
    if (mode === 'max') {
      return this.calculateMaxPurchase(baseCost, essence) > 0;
    }
    return essence >= this.cumulativeCost(baseCost, mode as number);
  }

  maxAutoCountMap = computed<Map<string, number>>(() => {
    const essence = this.essence();
    const map = new Map<string, number>();
    for (const up of this.unlockedUpgrades()) {
      map.set(up.name, this.calculateMaxPurchase(up.cost, essence));
    }
    return map;
  });

  maxClickCountMap = computed<Map<string, number>>(() => {
    const essence = this.essence();
    const map = new Map<string, number>();
    for (const up of this.unlockedClickUpgrades()) {
      map.set(up.name, this.calculateMaxPurchase(up.cost, essence));
    }
    return map;
  });

  nextAutoUnlockCost = computed<number | null>(() => {
    const locked = this.upgradesList().filter((u) => u.amount === 0 && this.totalEssence() < u.cost / 2);
    if (locked.length === 0) return null;
    return Math.ceil(locked[0].cost / 2);
  });

  nextClickUnlockInfo = computed<{ clicks: number; after?: string } | null>(() => {
    const unlockedNames = new Set(this.unlockedClickUpgrades().map((u) => u.name));
    const locked = this.clickUpgradesList().filter((u) => !unlockedNames.has(u.name));
    if (locked.length === 0) return null;
    return {
      clicks: locked[0].unlockClicks ?? 0,
      after: locked[0].unlockAfter,
    };
  });

  readonly tabOrder: readonly ('auto' | 'click' | 'trophies' | 'prestige')[] = [
    'auto',
    'click',
    'trophies',
    'prestige',
  ];

  activeTab = signal<'auto' | 'click' | 'trophies' | 'prestige'>('auto');
  setTab(tab: 'auto' | 'click' | 'trophies' | 'prestige'): void {
    this.activeTab.set(tab);
  }

  onTabKeydown(event: KeyboardEvent, current: 'auto' | 'click' | 'trophies' | 'prestige'): void {
    const idx = this.tabOrder.indexOf(current);
    let nextIdx = -1;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % this.tabOrder.length;
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + this.tabOrder.length) % this.tabOrder.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = this.tabOrder.length - 1;
    if (nextIdx === -1) return;

    event.preventDefault();
    const nextTab = this.tabOrder[nextIdx];
    this.setTab(nextTab);
    setTimeout(() => {
      document.getElementById(`tab-${nextTab}`)?.focus();
    }, 0);
  }

  hintsDismissed = signal<boolean>(
    typeof localStorage !== 'undefined' &&
      localStorage.getItem('fearIdleHintsDismissed') === '1'
  );

  dismissHints(): void {
    this.hintsDismissed.set(true);
    try {
      localStorage.setItem('fearIdleHintsDismissed', '1');
    } catch {
      /* localStorage indisponivel — segue sem persistir */
    }
  }

  currentHint = computed<string | null>(() => {
    if (this.hintsDismissed()) return null;
    if (this.prestigeLevel() >= 1) return null;
    if (this.totalManualClicks() === 0) {
      return 'Clique em "Canalizar Essência" para começar sua jornada.';
    }
    if (this.totalAutoUpgradesBought() === 0 && this.essence() >= 10) {
      return 'Abra a aba Automáticas e compre "Vela Sussurrante" para gerar essência automaticamente.';
    }
    if (this.totalClickUpgradesBought() === 0 && this.essence() >= 50) {
      return 'Aba Canalização: fortaleça seus cliques com manifestações manuais.';
    }
    if (this.comboCount() === 0 && this.totalManualClicks() < 20) {
      return 'Cliques rápidos seguidos formam um combo — cada hit aumenta o ganho em +2%.';
    }
    if (this.calculatePrestigeGain() >= 1) {
      return 'Você já pode Despertar o Legado! Reinicie a vida atual em troca de bônus permanentes.';
    }
    return null;
  });

  showImportModal: boolean = false;
  importedSaveData: string = '';
  importErrorMessage = signal<string>('');

  openImportModal(): void {
    this.importErrorMessage.set('');
    this.showImportModal = true;
  }

  closeImportModal(): void {
    this.showImportModal = false;
    this.importErrorMessage.set('');
  }

  showExportTextModal: boolean = false;
  exportedSaveText: string = '';

  showTrophyDetailsModal: boolean = false;
  selectedTrophy: Trophy | null = null;

  showUpgradeDetailsModal: boolean = false;
  selectedUpgrade: Upgrade | ClickUpgrade | PrestigeUpgrade | null = null;
  selectedUpgradeType: 'auto' | 'click' | 'prestige' | null = null;

  showStatsModal: boolean = false;

  showAlertModal: boolean = false;
  alertModalMessage: string = '';

  showConfirmModal: boolean = false;
  confirmModalTitle: string = 'Confirmação';
  confirmModalMessage: string = '';
  confirmButtonText: string = 'Confirmar';
  cancelButtonText: string = 'Cancelar';
  confirmButtonDanger: boolean = false;
  private confirmCallback: (() => void) | null = null;

  prestigeEssence = signal(0);
  prestigeLevel = signal(0);

  readonly baseClickValue = signal(1);
  comboCount = signal(0);
  highestCombo = signal(0);
  totalManualClicks = signal(0);
  totalPlaytime = signal(0);
  comboPulseParity = signal(false);
  comboDecayParity = signal(false);
  comboMilestoneParity = signal(false);
  comboDying = signal(false);
  lastBoughtName = signal<string | null>(null);
  lastBoughtParity = signal(false);
  private boughtClearTimeout: any;
  private flashBought(name: string): void {
    if (this.boughtClearTimeout) clearTimeout(this.boughtClearTimeout);
    this.lastBoughtName.set(name);
    this.lastBoughtParity.update((v) => !v);
    this.boughtClearTimeout = setTimeout(() => {
      this.lastBoughtName.set(null);
    }, 600);
  }
  fanfareTrophy = signal<{ icon: string; title: string } | null>(null);
  private fanfareQueue: { icon: string; title: string }[] = [];
  private fanfareClearTimeout: any;
  liveAnnouncement = signal<string>('');
  isPrestiging = signal(false);
  private prestigeClearTimeout: any;
  displayEssence = signal(0);
  private essenceRafId: number | null = null;
  private comboResetTimeout: any;
  private comboDyingTimeout: any;
  private readonly COMBO_MILESTONES = new Set([10, 25, 50, 100, 200, 500, 1000]);

  activeToasts = signal<Toast[]>([]);
  private nextToastId = 0;
  private lastTickTime = 0;
  private lastSaveTime = 0;
  private lastTrophyCheckTime = 0;
  private playtimeAccumulator = 0;
  private readonly OFFLINE_CAP_SECONDS = 8 * 60 * 60;
  private readonly AUTOSAVE_INTERVAL_MS = 5 * 60 * 1000;
  private readonly TROPHY_CHECK_INTERVAL_MS = 1000;
  private readonly MULTIPLIER_SOFT_CAP = 50;
  private readonly MULTIPLIER_HARD_CAP = 1e100;

  readonly placeholderIcon =
    "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 56 56'><rect width='56' height='56' rx='8' fill='%2316131c'/><text x='28' y='38' text-anchor='middle' font-family='serif' font-size='32' fill='%23efe8d8'>?</text></svg>";

  private audioContext: AudioContext | null = null;
  private getAudioContext(): AudioContext | null {
    if (this.audioContext) return this.audioContext;
    const Ctor =
      (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctor) return null;
    try {
      this.audioContext = new Ctor();
      return this.audioContext;
    } catch {
      return null;
    }
  }
  private triggerPrestigeCinematic(): void {
    if (this.prestigeClearTimeout) clearTimeout(this.prestigeClearTimeout);
    this.isPrestiging.set(true);
    this.prestigeClearTimeout = setTimeout(() => {
      this.isPrestiging.set(false);
    }, 1200);
  }

  private triggerTrophyFanfare(icon: string, title: string): void {
    this.liveAnnouncement.set(`Revelação Sombria desbloqueada: ${title}`);
    this.fanfareQueue.push({ icon, title });
    if (!this.fanfareTrophy()) {
      this.playNextFanfare();
    }
  }

  private playNextFanfare(): void {
    const next = this.fanfareQueue.shift();
    if (!next) {
      this.fanfareTrophy.set(null);
      return;
    }
    if (this.fanfareClearTimeout) clearTimeout(this.fanfareClearTimeout);
    this.fanfareTrophy.set(next);
    this.fanfareClearTimeout = setTimeout(() => {
      this.fanfareTrophy.set(null);
      if (this.fanfareQueue.length > 0) {
        setTimeout(() => this.playNextFanfare(), 180);
      }
    }, 2000);
  }

  private playTrophyChime(): void {
    const ctx = this.getAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.15, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);
      gain.connect(ctx.destination);
      [880, 1320, 1760].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + i * 0.06);
        osc.connect(gain);
        osc.start(now + i * 0.06);
        osc.stop(now + 0.6);
      });
    } catch {
      /* silently fail */
    }
  }

  private dampenedPow(base: number, amount: number): number {
    if (amount <= this.MULTIPLIER_SOFT_CAP) {
      return Math.pow(base, amount);
    }
    const overflow = amount - this.MULTIPLIER_SOFT_CAP;
    const effective = this.MULTIPLIER_SOFT_CAP + Math.sqrt(overflow);
    return Math.pow(base, effective);
  }

  private clampMultiplier(value: number): number {
    if (!Number.isFinite(value) || value < 0) return 1;
    return Math.min(value, this.MULTIPLIER_HARD_CAP);
  }
  clickFloaters = signal<
    {
      id: number;
      value: string;
      x: number;
      y: number;
      rot: number;
      drift: number;
      tier: 'sm' | 'md' | 'lg' | 'xl';
      expiresAt: number;
    }[]
  >([]);
  private nextFloaterId = 0;
  private readonly FLOATER_TTL_MS = 1200;
  private readonly FLOATER_CAP = 15;

  readonly TROPHY_BONUS_PER_EARNED = 0.005;
  trophyBonus = computed(
    () => 1 + this.TROPHY_BONUS_PER_EARNED * this.unlockedTrophiesCount()
  );

  globalMultiplier = computed(() => {
    let multiplier = 1;
    this.prestigeUpgradesList().forEach((up) => {
      if (up.type === 'global') {
        multiplier *= this.dampenedPow(up.multiplierValue, up.amount);
      }
    });
    multiplier *= 1 + this.prestigeLevel() * 0.1;
    multiplier *= this.trophyBonus();
    return this.clampMultiplier(multiplier);
  });

  clickValue = computed(() => {
    const base = this.baseClickValue();
    let clickUpgradeMultiplier = 1;
    this.clickUpgradesList().forEach((up) => {
      clickUpgradeMultiplier *= this.dampenedPow(
        1 + up.clickMultiplier,
        up.amount
      );
    });
    let globalClickPrestigeMultiplier = 1;
    this.prestigeUpgradesList().forEach((up) => {
      if (up.type === 'click') {
        globalClickPrestigeMultiplier *= this.dampenedPow(
          1 + up.multiplierValue,
          up.amount
        );
      }
    });
    return this.clampMultiplier(
      base * clickUpgradeMultiplier * globalClickPrestigeMultiplier
    );
  });

  dpsValue = computed(() => {
    const baseDps = this.upgradesList().reduce(
      (acc, up) => acc + up.dps * up.amount,
      0
    );
    let globalDpsPrestigeMultiplier = 1;
    this.prestigeUpgradesList().forEach((up) => {
      if (up.type === 'dps') {
        globalDpsPrestigeMultiplier *= this.dampenedPow(
          up.multiplierValue,
          up.amount
        );
      }
    });
    return this.clampMultiplier(baseDps * globalDpsPrestigeMultiplier);
  });

  essencePerSecond = computed(() => this.dpsValue() * this.globalMultiplier());

  comboMultiplier = computed(() => {
    return 1 + this.comboCount() * 0.02;
  });

  unlockedPrestigeUpgrades = computed(() => {
    const currentPrestigeEssence = this.prestigeEssence();
    return this.prestigeUpgradesList()
      .map((up) => ({
        ...up,
        unlocked: currentPrestigeEssence >= up.cost || up.amount > 0,
      }))
      .filter((up) => up.unlocked);
  });

  unlockedClickUpgrades = computed(() => {
    const totalClicksMade = this.totalManualClicks();
    const clickList = this.clickUpgradesList();

    return clickList.filter((up) => {
      if (up.amount > 0) return true;
      if (!up.unlockClicks && !up.unlockAfter) return true;
      const clicksOk = up.unlockClicks
        ? totalClicksMade >= up.unlockClicks
        : false;
      const prevOk = up.unlockAfter
        ? (clickList.find((u) => u.name === up.unlockAfter)?.amount ?? 0) > 0
        : false;
      return clicksOk || prevOk;
    });
  });

  upgrades = computed(() => {
    const total = this.totalEssence();
    return this.upgradesList()
      .map((up) => ({
        ...up,
        unlocked: total >= up.cost / 2 || up.amount > 0,
      }))
      .filter((up) => up.unlocked);
  });

  unlockedUpgrades = computed(() => {
    return this.upgrades().filter((up) => up.unlocked);
  });

  totalAutoUpgradesBought = computed(() => {
    return this.upgradesList().reduce((sum, up) => sum + up.amount, 0);
  });

  totalClickUpgradesBought = computed(() => {
    return this.clickUpgradesList().reduce((sum, up) => sum + up.amount, 0);
  });

  totalPrestigeUpgradesBought = computed(() => {
    return this.prestigeUpgradesList().reduce((sum, up) => sum + up.amount, 0);
  });

  unlockedTrophiesCount = computed(() => {
    return this.trophiesList().filter((t) => t.earned).length;
  });

  private gameInterval: any;

  constructor() {}

  private logError(...args: any[]): void {
    if (isDevMode()) {
      console.error(...args);
    }
  }

  private logWarn(...args: any[]): void {
    if (isDevMode()) {
      console.warn(...args);
    }
  }

  private hasOpenModal(): boolean {
    return (
      this.showAlertModal ||
      this.showConfirmModal ||
      this.showTrophyDetailsModal ||
      this.showUpgradeDetailsModal ||
      this.showStatsModal ||
      this.showExportTextModal ||
      this.showImportModal
    );
  }

  @HostListener('document:keydown', ['$event'])
  onGlobalKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      if (this.showAlertModal) this.closeAlert();
      else if (this.showConfirmModal) this.cancelConfirm();
      else if (this.showTrophyDetailsModal) this.closeTrophyDetailsModal();
      else if (this.showUpgradeDetailsModal) this.closeUpgradeDetailsModal();
      else if (this.showStatsModal) this.closeStatsModal();
      else if (this.showExportTextModal) this.showExportTextModal = false;
      else if (this.showImportModal) this.closeImportModal();
      return;
    }

    if (this.hasOpenModal()) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
      return;
    }

    if (event.key >= '1' && event.key <= '4' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const idx = Number(event.key) - 1;
      const tab = this.tabOrder[idx];
      if (tab) {
        this.setTab(tab);
      }
    }
  }

  showAlert(message: string): void {
    this.alertModalMessage = message;
    this.showAlertModal = true;
  }

  closeAlert(): void {
    this.showAlertModal = false;
    this.alertModalMessage = '';
  }

  showConfirm(
    message: string,
    callback: () => void,
    options?: {
      title?: string;
      confirmText?: string;
      cancelText?: string;
      danger?: boolean;
    }
  ): void {
    this.confirmModalTitle = options?.title ?? 'Confirmação';
    this.confirmModalMessage = message;
    this.confirmButtonText = options?.confirmText ?? 'Confirmar';
    this.cancelButtonText = options?.cancelText ?? 'Cancelar';
    this.confirmButtonDanger = options?.danger ?? false;
    this.confirmCallback = callback;
    this.showConfirmModal = true;
  }

  confirmAction(): void {
    this.showConfirmModal = false;
    if (this.confirmCallback) {
      this.confirmCallback();
      this.confirmCallback = null;
    }
  }

  cancelConfirm(): void {
    this.showConfirmModal = false;
    this.confirmCallback = null;
  }

  resetGame(): void {
    this.showConfirm(
      'Todo o progresso atual, manifestações e Essência Ancestral serão apagados permanentemente. Esta ação não pode ser desfeita.',
      () => {
        localStorage.removeItem('fearIdleGame');
        window.location.reload();
      },
      {
        title: 'Resetar progresso?',
        confirmText: 'Resetar tudo',
        cancelText: 'Manter progresso',
        danger: true,
      }
    );
  }

  ngOnInit(): void {
    this.loadGame();
    this.startGameLoop();
    this.displayEssence.set(Math.floor(this.essence()));
    this.startEssenceTween();
  }

  ngOnDestroy(): void {
    clearInterval(this.gameInterval);
    if (this.comboResetTimeout) {
      clearTimeout(this.comboResetTimeout);
    }
    if (this.comboDyingTimeout) {
      clearTimeout(this.comboDyingTimeout);
    }
    if (this.essenceRafId !== null) {
      cancelAnimationFrame(this.essenceRafId);
    }
    if (this.boughtClearTimeout) clearTimeout(this.boughtClearTimeout);
    if (this.fanfareClearTimeout) clearTimeout(this.fanfareClearTimeout);
    if (this.prestigeClearTimeout) clearTimeout(this.prestigeClearTimeout);
    this.activeToasts().forEach((toast) => {
      if (toast.timeoutId) clearTimeout(toast.timeoutId);
    });
    this.saveGame();
  }

  private startEssenceTween(): void {
    const step = () => {
      const target = Math.floor(this.essence());
      const current = this.displayEssence();
      if (current !== target) {
        const diff = target - current;
        // Aproxima 18% por frame; minimo 1 unidade quando perto.
        const stepSize = Math.max(1, Math.ceil(Math.abs(diff) * 0.18));
        const delta = diff > 0 ? Math.min(stepSize, diff) : Math.max(-stepSize, diff);
        this.displayEssence.set(current + delta);
      }
      this.essenceRafId = requestAnimationFrame(step);
    };
    this.essenceRafId = requestAnimationFrame(step);
  }

  private encodeToBase64(str: string): string {
    const encoder = new TextEncoder();
    const bytes = encoder.encode(str);
    let binary = '';
    bytes.forEach((b) => (binary += String.fromCharCode(b)));
    return btoa(binary);
  }

  private decodeFromBase64(base64: string): string {
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }

  private computeChecksum(data: string): string {
    let hash = 0;
    for (let i = 0; i < data.length; i++) {
      const char = data.charCodeAt(i);
      hash = ((hash << 5) - hash + char) | 0;
    }
    return (hash >>> 0).toString(36);
  }

  private serializeWithChecksum(jsonStr: string): string {
    const checksum = this.computeChecksum(jsonStr);
    const payload = JSON.stringify({ d: jsonStr, c: checksum });
    return this.encodeToBase64(payload);
  }

  private deserializeWithChecksum(encoded: string): string {
    const decoded = this.decodeFromBase64(encoded);

    try {
      const wrapper = JSON.parse(decoded);
      if (wrapper.d && wrapper.c) {
        const expectedChecksum = this.computeChecksum(wrapper.d);
        if (wrapper.c !== expectedChecksum) {
          throw new Error('Save corrompido: checksum inválido.');
        }
        return wrapper.d;
      }
    } catch (e: any) {
      if (e.message?.includes('checksum')) throw e;
    }

    return decoded;
  }

  private startGameLoop(): void {
    const now = Date.now();
    this.lastTickTime = now;
    this.lastSaveTime = now;
    this.lastTrophyCheckTime = now;

    this.gameInterval = setInterval(() => {
      const tickNow = Date.now();
      const deltaSec = (tickNow - this.lastTickTime) / 1000;
      this.lastTickTime = tickNow;

      const gain = this.essencePerSecond() * deltaSec;
      if (gain > 0 && Number.isFinite(gain)) {
        this.essence.update((v) => v + gain);
        this.totalEssence.update((v) => v + gain);
      }

      this.playtimeAccumulator += deltaSec;
      if (this.playtimeAccumulator >= 1) {
        const whole = Math.floor(this.playtimeAccumulator);
        this.totalPlaytime.update((v) => v + whole);
        this.playtimeAccumulator -= whole;
      }

      this.gcFloaters(tickNow);

      if (tickNow - this.lastTrophyCheckTime >= this.TROPHY_CHECK_INTERVAL_MS) {
        this.lastTrophyCheckTime = tickNow;
        this.checkTrophyProgress(
          this.totalEssence(),
          this.totalManualClicks(),
          this.highestCombo(),
          this.prestigeLevel(),
          this.prestigeEssence(),
          this.globalMultiplier()
        );
      }

      if (tickNow - this.lastSaveTime >= this.AUTOSAVE_INTERVAL_MS) {
        this.lastSaveTime = tickNow;
        this.saveGame();
      }
    }, 100);
  }

  private applyOfflineProgress(savedAt: number): void {
    if (!Number.isFinite(savedAt) || savedAt <= 0) return;
    const now = Date.now();
    const elapsedSec = Math.min(
      Math.max(0, (now - savedAt) / 1000),
      this.OFFLINE_CAP_SECONDS
    );
    if (elapsedSec < 1) return;

    const gain = this.essencePerSecond() * elapsedSec;
    if (!Number.isFinite(gain) || gain <= 0) return;

    this.essence.update((v) => v + gain);
    this.totalEssence.update((v) => v + gain);
    this.totalPlaytime.update((v) => v + Math.floor(elapsedSec));

    const cappedHours = (elapsedSec / 3600).toFixed(1);
    this.pushToast(
      `Bem-vindo de volta! +${this.formatNumber(gain, false)} essência em ${cappedHours}h offline.`,
      '🌙'
    );
  }

  private pushToast(message: string, icon = '✨', ttlMs = 10000): void {
    const toast: Toast = { id: this.nextToastId++, message, icon, show: false };
    this.activeToasts.update((toasts) => [...toasts, toast]);
    // Forca 2 paints (estado inicial + show=true) para que a transition dispare.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        this.activeToasts.update((toasts) =>
          toasts.map((t) => (t.id === toast.id ? { ...t, show: true } : t))
        );
      })
    );
    toast.timeoutId = setTimeout(() => {
      this.activeToasts.update((toasts) =>
        toasts.filter((t) => t.id !== toast.id)
      );
    }, ttlMs);
  }

  public darkEssence(): number {
    return Math.floor(this.essence());
  }

  manualClick(): void {
    this.totalManualClicks.update((v) => v + 1);
    this.comboCount.update((v) => v + 1);
    this.comboPulseParity.update((v) => !v);
    this.comboDecayParity.update((v) => !v);

    if (this.COMBO_MILESTONES.has(this.comboCount())) {
      this.comboMilestoneParity.update((v) => !v);
    }

    if (this.comboCount() > this.highestCombo()) {
      this.highestCombo.set(this.comboCount());
    }

    if (this.comboResetTimeout) {
      clearTimeout(this.comboResetTimeout);
    }
    if (this.comboDyingTimeout) {
      clearTimeout(this.comboDyingTimeout);
    }
    this.comboDying.set(false);

    this.comboResetTimeout = setTimeout(() => {
      this.comboDying.set(true);
      this.comboDyingTimeout = setTimeout(() => {
        this.comboDying.set(false);
        this.comboCount.set(0);
      }, 600);
    }, 3000);

    const gain =
      this.clickValue() * this.comboMultiplier() * this.globalMultiplier();
    if (Number.isFinite(gain) && gain > 0) {
      this.essence.update((v) => v + gain);
      this.totalEssence.update((v) => v + gain);
      this.spawnClickFloater(gain);
    }

    this.checkTrophyProgress(
      this.totalEssence(),
      this.totalManualClicks(),
      this.highestCombo(),
      this.prestigeLevel(),
      this.prestigeEssence(),
      this.globalMultiplier()
    );
  }

  private spawnClickFloater(value: number): void {
    if (this.clickFloaters().length >= this.FLOATER_CAP) return;
    const baseValue = this.clickValue() * this.globalMultiplier();
    let tier: 'sm' | 'md' | 'lg' | 'xl' = 'sm';
    if (value >= baseValue * 5) tier = 'xl';
    else if (value >= baseValue * 2.5) tier = 'lg';
    else if (value >= baseValue * 1.5) tier = 'md';
    const floater = {
      id: this.nextFloaterId++,
      value: '+' + this.formatNumber(value, true),
      x: 20 + Math.random() * 60,
      y: 8 + Math.random() * 20,
      rot: (Math.random() - 0.5) * 30,
      drift: (Math.random() - 0.5) * 40,
      tier,
      expiresAt: Date.now() + this.FLOATER_TTL_MS,
    };
    this.clickFloaters.update((f) => [...f, floater]);
  }

  private gcFloaters(now: number): void {
    const list = this.clickFloaters();
    if (list.length === 0) return;
    if (list[0].expiresAt > now) return;
    this.clickFloaters.set(list.filter((fl) => fl.expiresAt > now));
  }

  private serializeGameState(): string {
    const gameState = {
      essence: this.essence(),
      totalEssence: this.totalEssence(),
      upgradesList: this.upgradesList(),
      trophiesList: this.trophiesList(),
      clickUpgradesList: this.clickUpgradesList(),
      highestCombo: this.highestCombo(),
      totalManualClicks: this.totalManualClicks(),
      prestigeEssence: this.prestigeEssence(),
      prestigeLevel: this.prestigeLevel(),
      prestigeUpgradesList: this.prestigeUpgradesList(),
      totalPlaytime: this.totalPlaytime(),
      lastSavedAt: Date.now(),
      saveVersion: this.SAVE_VERSION,
    };
    return this.serializeWithChecksum(JSON.stringify(gameState));
  }

  private applyGameState(gameState: any): void {
    const finite = (v: any, fallback = 0) =>
      typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback;
    this.essence.set(finite(gameState.essence));
    this.totalEssence.set(finite(gameState.totalEssence));
    this.comboCount.set(0);
    this.highestCombo.set(finite(gameState.highestCombo));
    this.totalManualClicks.set(finite(gameState.totalManualClicks));
    this.prestigeEssence.set(finite(gameState.prestigeEssence));
    this.prestigeLevel.set(finite(gameState.prestigeLevel));
    this.totalPlaytime.set(finite(gameState.totalPlaytime));

    this.upgradesList.set(
      this.mergeList(this.upgradesList(), gameState.upgradesList || [], 'name', true)
    );
    this.clickUpgradesList.set(
      this.mergeList(this.clickUpgradesList(), gameState.clickUpgradesList || [], 'name', true)
    );
    this.prestigeUpgradesList.set(
      this.mergeList(this.prestigeUpgradesList(), gameState.prestigeUpgradesList || [], 'name', true)
    );
    this.trophiesList.set(
      this.mergeList(this.trophiesList(), gameState.trophiesList || [], 'title', false)
    );
  }

  private mergeList<T extends Record<string, any>>(
    defaults: T[],
    saved: T[],
    key: string,
    includeCost: boolean
  ): T[] {
    return defaults.map((def) => {
      const s = saved.find((item) => item[key] === def[key]);
      if (!s) return def;
      const merged: any = { ...def, amount: s['amount'] ?? def['amount'] };
      if (includeCost && s['cost'] !== undefined) merged['cost'] = s['cost'];
      if (s['earned'] !== undefined) merged['earned'] = s['earned'];
      if (s['description']) merged['description'] = s['description'];
      return merged as T;
    });
  }

  private saveGame(): void {
    try {
      localStorage.setItem('fearIdleGame', this.serializeGameState());
    } catch (e) {
      this.logError('Erro ao salvar o jogo no localStorage:', e);
    }
  }

  saveGameManually(): void {
    this.saveGame();
    this.pushToast('Jogo salvo manualmente.', '🕯️', 4000);
    this.liveAnnouncement.set('Jogo salvo manualmente.');
  }

  exportSave(): void {
    try {
      const saveDataString = this.serializeGameState();

      this.exportedSaveText = saveDataString;
      this.showExportTextModal = true;

      navigator.clipboard
        .writeText(saveDataString)
        .then(() => {})
        .catch((err) => {
          this.logWarn(
            'Falha ao copiar automaticamente para a área de transferência:',
            err
          );
        });
    } catch (e: any) {
      this.logError('Erro ao gerar save:', e);
      this.showAlert(
        'Não foi possível gerar o código do save. Tente novamente.'
      );
    }
  }

  copyExportedSaveText(): void {
    navigator.clipboard
      .writeText(this.exportedSaveText)
      .then(() => {
        this.showExportTextModal = false;
        this.pushToast('Código do save copiado.', '📋', 4000);
      })
      .catch((err) => {
        this.logError('Erro ao copiar o texto do save:', err);
        this.showAlert(
          'Não foi possível copiar automaticamente. Selecione o texto abaixo e copie manualmente.'
        );
      });
  }

  loadGame(): void {
    try {
      const savedState = localStorage.getItem('fearIdleGame');
      if (savedState) {
        let decodedData: string;
        try {
          decodedData = this.deserializeWithChecksum(savedState);
        } catch (e: any) {
          this.logError('Erro de decodificação no loadGame (Base64/UTF-8):', e);
          throw new Error('Save corrompido ou de formato antigo/inválido.');
        }

        const gameState = this.migrateGameState(JSON.parse(decodedData));

        if (
          typeof gameState.essence !== 'number' ||
          typeof gameState.totalEssence !== 'number' ||
          !Array.isArray(gameState.upgradesList) ||
          !Array.isArray(gameState.trophiesList)
        ) {
          throw new Error(
            'Dados de save inválidos: formato principal incorreto.'
          );
        }

        this.applyGameState(gameState);
        this.applyOfflineProgress(gameState.lastSavedAt);
      }
    } catch (e: any) {
      this.logError('Erro ao carregar o jogo do localStorage:', e);
      const corruptedSave = localStorage.getItem('fearIdleGame');
      if (corruptedSave) {
        localStorage.setItem('fearIdleGame_backup', corruptedSave);
      }
      localStorage.removeItem('fearIdleGame');
      this.showAlert(
        'Erro ao carregar o save. Um backup foi salvo como "fearIdleGame_backup". Use "Novo Jogo" para recomeçar.'
      );
    }
  }

  private isSafeNumber(value: unknown): value is number {
    return typeof value === 'number' && isFinite(value) && value >= 0;
  }

  private readonly MAX_IMPORT_AMOUNT = 1e9;
  private readonly MAX_IMPORT_PRESTIGE_LEVEL = 1e5;
  private readonly SAVE_VERSION = 2;

  private migrateGameState(gameState: any): any {
    const v = typeof gameState.saveVersion === 'number' ? gameState.saveVersion : 1;
    if (v > this.SAVE_VERSION) {
      throw new Error(
        `Save de versão ${v} é mais recente que a suportada (${this.SAVE_VERSION}). Atualize o jogo.`
      );
    }
    // v1 -> v2: nenhuma transformacao necessaria. Campos novos
    // (lastSavedAt, etc) sao tratados com fallback no applyGameState.
    return gameState;
  }
  private isBoundedNumber(value: unknown, max: number): value is number {
    return this.isSafeNumber(value) && value <= max;
  }

  importSave(): void {
    const trimmed = this.importedSaveData.trim();
    if (!trimmed) {
      this.importErrorMessage.set('Cole o código do save no campo acima antes de importar.');
      return;
    }

    try {
      const decodedData = this.deserializeWithChecksum(trimmed);
      const gameState = this.migrateGameState(JSON.parse(decodedData));

      if (
        !this.isSafeNumber(gameState.essence) ||
        !this.isSafeNumber(gameState.totalEssence) ||
        !Array.isArray(gameState.upgradesList) ||
        !Array.isArray(gameState.trophiesList)
      ) {
        throw new Error(
          'Formato principal inválido. Copie o código completo do save e tente novamente.'
        );
      }

      if (
        !this.isSafeNumber(gameState.highestCombo) ||
        !this.isSafeNumber(gameState.totalManualClicks) ||
        !this.isSafeNumber(gameState.prestigeEssence) ||
        !this.isBoundedNumber(
          gameState.prestigeLevel,
          this.MAX_IMPORT_PRESTIGE_LEVEL
        ) ||
        !Array.isArray(gameState.clickUpgradesList) ||
        !Array.isArray(gameState.prestigeUpgradesList) ||
        !this.isSafeNumber(gameState.totalPlaytime)
      ) {
        throw new Error(
          'Propriedades de progresso ausentes ou fora dos limites permitidos.'
        );
      }

      for (const up of gameState.upgradesList) {
        if (
          typeof up.name !== 'string' ||
          !this.isSafeNumber(up.cost) ||
          !this.isSafeNumber(up.dps) ||
          !this.isBoundedNumber(up.amount, this.MAX_IMPORT_AMOUNT) ||
          typeof up.description !== 'string'
        ) {
          throw new Error(
            'Lista de manifestações automáticas corrompida ou inválida.'
          );
        }
      }

      for (const up of gameState.clickUpgradesList) {
        if (
          typeof up.name !== 'string' ||
          !this.isSafeNumber(up.cost) ||
          !this.isSafeNumber(up.clickMultiplier) ||
          !this.isBoundedNumber(up.amount, this.MAX_IMPORT_AMOUNT) ||
          typeof up.description !== 'string'
        ) {
          throw new Error(
            'Lista de manifestações de canalização corrompida ou inválida.'
          );
        }
      }
      for (const up of gameState.prestigeUpgradesList) {
        if (
          typeof up.name !== 'string' ||
          !this.isSafeNumber(up.cost) ||
          !this.isSafeNumber(up.multiplierValue) ||
          typeof up.type !== 'string' ||
          !this.isBoundedNumber(up.amount, this.MAX_IMPORT_AMOUNT) ||
          typeof up.description !== 'string'
        ) {
          throw new Error(
            'Lista de upgrades de legado corrompida ou inválida.'
          );
        }
      }

      for (const tr of gameState.trophiesList) {
        if (
          typeof tr.title !== 'string' ||
          typeof tr.description !== 'string' ||
          typeof tr.earned !== 'boolean' ||
          typeof tr.icon !== 'string'
        ) {
          throw new Error(
            'Lista de revelações corrompida ou inválida.'
          );
        }
      }

      this.applyGameState(gameState);

      this.showImportModal = false;
      this.importedSaveData = '';
      this.importErrorMessage.set('');
      this.pushToast('Progresso importado com sucesso.', '✨', 5000);
    } catch (e: any) {
      this.logError('Erro ao importar save:', e);
      const detail =
        typeof e?.message === 'string' && e.message.trim().length > 0
          ? e.message
          : 'Código inválido ou incompleto.';
      this.importErrorMessage.set(
        `Não foi possível importar o save: ${detail} Verifique se todo o texto foi colado sem cortes.`
      );
    }
  }

  public formatPlaytime(totalSeconds: number): string {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    const formattedHours = String(hours).padStart(2, '0');
    const formattedMinutes = String(minutes).padStart(2, '0');
    const formattedSeconds = String(seconds).padStart(2, '0');

    return `${formattedHours}:${formattedMinutes}:${formattedSeconds}`;
  }

  viewStats(): void {
    this.showStatsModal = true;
  }

  closeStatsModal(): void {
    this.showStatsModal = false;
  }

  private readonly PRESTIGE_BASE_THRESHOLD = 10_000_000;
  private readonly PRESTIGE_THRESHOLD_GROWTH = 1.5;

  prestigeThreshold = computed(
    () =>
      this.PRESTIGE_BASE_THRESHOLD *
      Math.pow(this.PRESTIGE_THRESHOLD_GROWTH, this.prestigeLevel())
  );

  calculatePrestigeGain(): number {
    const threshold = this.prestigeThreshold();
    if (this.totalEssence() < threshold) return 0;
    return Math.floor(Math.cbrt(this.totalEssence() / threshold));
  }

  prestigeGame(): void {
    const gain = this.calculatePrestigeGain();
    if (gain < 1) {
      this.showAlert(
        `Você precisa acumular pelo menos ${this.formatNumber(
          this.prestigeThreshold()
        )} de Essência nesta vida para despertar o Legado.`
      );
      return;
    }

    this.showConfirm(
      `Sua essência e manifestações desta vida serão reiniciadas, mantendo suas Revelações intactas. Você receberá +${this.formatNumber(
        gain,
        false
      )} Essência Ancestral.`,
      () => {
        this.triggerPrestigeCinematic();
        this.prestigeEssence.update((v) => v + gain);
        this.prestigeLevel.update((v) => v + 1);

        this.essence.set(0);
        this.totalEssence.set(0);

        this.upgradesList.update((list) =>
          list.map((up) => ({ ...up, amount: 0 }))
        );
        this.clickUpgradesList.update((list) =>
          list.map((up) => ({ ...up, amount: 0 }))
        );

        this.comboCount.set(0);
        this.totalManualClicks.set(0);

        const msg = `Legado Despertado! +${this.formatNumber(
          gain,
          false
        )} Essência Ancestral.`;
        this.pushToast(msg, '💎', 7000);
        this.liveAnnouncement.set(msg);
        this.saveGame();

        this.checkTrophyProgress(
          this.totalEssence(),
          this.totalManualClicks(),
          this.highestCombo(),
          this.prestigeLevel(),
          this.prestigeEssence(),
          this.globalMultiplier()
        );
      },
      {
        title: 'Despertar Legado?',
        confirmText: 'Despertar Legado',
        cancelText: 'Continuar nesta vida',
      }
    );
  }

  canAffordPrestigeUpgrade(upgradeName: string): boolean {
    const up = this.prestigeUpgradesList().find((u) => u.name === upgradeName);
    if (!up) return false;
    return this.prestigeEssence() >= up.cost;
  }

  buyPrestigeUpgrade(upgradeName: string): void {
    this.prestigeUpgradesList.update((currentPrestigeUpgrades) => {
      const idx = currentPrestigeUpgrades.findIndex(
        (u) => u.name === upgradeName
      );
      if (idx === -1) return currentPrestigeUpgrades;

      const up = currentPrestigeUpgrades[idx];

      if (this.prestigeEssence() < up.cost) {
        return currentPrestigeUpgrades;
      }

      this.prestigeEssence.update((v) => v - up.cost);

      const upgradesCopy = [...currentPrestigeUpgrades];
      upgradesCopy[idx] = {
        ...up,
        amount: up.amount + 1,
        cost: Math.round(up.cost * 2),
      };

      this.flashBought(up.name);
      this.saveGame();

      this.checkTrophyProgress(
        this.totalEssence(),
        this.totalManualClicks(),
        this.highestCombo(),
        this.prestigeLevel(),
        this.prestigeEssence(),
        this.globalMultiplier()
      );

      return upgradesCopy;
    });
  }

  private readonly COST_GROWTH = 1.15;

  private cumulativeCost(baseCost: number, count: number): number {
    let total = 0;
    let cur = baseCost;
    for (let i = 0; i < count; i++) {
      total += cur;
      cur = Math.round(cur * this.COST_GROWTH);
    }
    return total;
  }

  getCostForCurrentMode(upgrade: { cost: number }): number {
    const mode = this.currentPurchaseMode();
    if (mode === 'max') {
      const maxBuy = this.calculateMaxPurchase(upgrade.cost, this.essence());
      if (maxBuy === 0) return upgrade.cost;
      return this.cumulativeCost(upgrade.cost, maxBuy);
    }
    return this.cumulativeCost(upgrade.cost, mode as number);
  }

  getUpgradeCostForCurrentMode(upgrade: Upgrade): number {
    return this.getCostForCurrentMode(upgrade);
  }

  getClickUpgradeCostForCurrentMode(upgrade: ClickUpgrade): number {
    return this.getCostForCurrentMode(upgrade);
  }

  private calculateMaxPurchase(
    initialCost: number,
    currentEssence: number
  ): number {
    let purchaseCount = 0;
    let tempCost = initialCost;

    if (tempCost <= 0) return 0;

    while (currentEssence >= tempCost && purchaseCount < 1000000) {
      currentEssence -= tempCost;
      purchaseCount++;
      tempCost = Math.round(tempCost * this.COST_GROWTH);
      if (tempCost <= 0) break;
    }
    return purchaseCount;
  }

  public formatNumber(num: number, isDps: boolean = false): string {
    if (!Number.isFinite(num)) {
      if (Number.isNaN(num)) return '?';
      return num < 0 ? '-∞' : '∞';
    }
    if (num === 0) return '0';
    if (Math.abs(num) < 1 && isDps) return num.toFixed(2);
    if (Math.abs(num) < 1000 && !isDps) return num.toFixed(0);

    const si = [
      { value: 1, symbol: '' },
      { value: 1e3, symbol: 'K' },
      { value: 1e6, symbol: 'M' },
      { value: 1e9, symbol: 'B' },
      { value: 1e12, symbol: 'T' },
      { value: 1e15, symbol: 'Qa' },
      { value: 1e18, symbol: 'Qi' },
      { value: 1e21, symbol: 'Sx' },
      { value: 1e24, symbol: 'Sp' },
      { value: 1e27, symbol: 'Oc' },
      { value: 1e30, symbol: 'No' },
      { value: 1e33, symbol: 'De' },
    ];

    if (Math.abs(num) >= 1e36) return num.toExponential(2);
    let i;
    for (i = si.length - 1; i > 0; i--) {
      if (Math.abs(num) >= si[i].value) {
        break;
      }
    }

    const scaledNum = num / si[i].value;
    let precision: number;
    if (scaledNum < 10) precision = 2;
    else if (scaledNum < 100) precision = 1;
    else precision = 0;

    return scaledNum.toFixed(precision).replace(/\.0+$/, '') + si[i].symbol;
  }

  canAffordUpgrade(
    index: number,
    multiplier: number | string,
    type: 'auto' | 'click'
  ): boolean {
    let upgradeCost: number;
    let currentUpgrade: Upgrade | ClickUpgrade | undefined;

    if (type === 'auto') {
      currentUpgrade = this.unlockedUpgrades()[index];
    } else {
      currentUpgrade = this.unlockedClickUpgrades()[index];
    }

    if (!currentUpgrade) return false;

    upgradeCost = currentUpgrade.cost;

    if (multiplier === 'max') {
      return this.calculateMaxPurchase(upgradeCost, this.essence()) > 0;
    }

    const totalCost = this.cumulativeCost(upgradeCost, multiplier as number);
    return this.essence() >= totalCost;
  }

  buyUpgrade(
    index: number,
    multiplier: number | string,
    type: 'auto' | 'click'
  ): void {
    if (type === 'auto') {
      this.upgradesList.update((currentUpgrades) => {
        const upgradesCopy = [...currentUpgrades];
        const clickedUpgradeFromUnlockedList = this.unlockedUpgrades()[index];

        if (!clickedUpgradeFromUnlockedList) return currentUpgrades;

        const up = upgradesCopy.find(
          (u) => u.name === clickedUpgradeFromUnlockedList.name
        );
        if (!up) return currentUpgrades;

        let actualMultiplier = multiplier as number;
        if (multiplier === 'max') {
          actualMultiplier = this.calculateMaxPurchase(up.cost, this.essence());
          if (actualMultiplier === 0) return currentUpgrades;
        }

        const totalCostExact = this.cumulativeCost(up.cost, actualMultiplier);
        let finalCost = up.cost;
        for (let i = 0; i < actualMultiplier; i++) {
          finalCost = Math.round(finalCost * this.COST_GROWTH);
        }

        if (this.essence() < totalCostExact) return currentUpgrades;

        up.amount += actualMultiplier;
        up.cost = finalCost;
        this.essence.update((v) => v - totalCostExact);
        this.flashBought(up.name);
        return upgradesCopy;
      });
    } else {
      this.clickUpgradesList.update((currentClickUpgrades) => {
        const clickUpgradesCopy = [...currentClickUpgrades];
        const clickedUpgradeFromUnlockedList =
          this.unlockedClickUpgrades()[index];

        if (!clickedUpgradeFromUnlockedList) return clickUpgradesCopy;

        const up = clickUpgradesCopy.find(
          (u) => u.name === clickedUpgradeFromUnlockedList.name
        );
        if (!up) return clickUpgradesCopy;

        let actualMultiplier = multiplier as number;
        if (multiplier === 'max') {
          actualMultiplier = this.calculateMaxPurchase(up.cost, this.essence());
          if (actualMultiplier === 0) return clickUpgradesCopy;
        }

        const totalCostExact = this.cumulativeCost(up.cost, actualMultiplier);
        let finalCost = up.cost;
        for (let i = 0; i < actualMultiplier; i++) {
          finalCost = Math.round(finalCost * this.COST_GROWTH);
        }

        if (this.essence() < totalCostExact) return clickUpgradesCopy;

        up.amount += actualMultiplier;
        up.cost = finalCost;
        this.essence.update((v) => v - totalCostExact);
        this.flashBought(up.name);
        return clickUpgradesCopy;
      });
    }
  }

  trackByTrophyTitle(index: number, trophy: Trophy): string {
    return trophy.title;
  }

  trackByUpgradeName(index: number, upgrade: Upgrade): string {
    return upgrade.name;
  }

  trackByClickUpgradeName(index: number, upgrade: ClickUpgrade): string {
    return upgrade.name;
  }

  trackByPrestigeUpgradeName(index: number, upgrade: PrestigeUpgrade): string {
    return upgrade.name;
  }



  viewTrophyDetails(trophy: Trophy): void {
    this.selectedTrophy = trophy;
    this.showTrophyDetailsModal = true;
  }

  closeTrophyDetailsModal(): void {
    this.showTrophyDetailsModal = false;
    this.selectedTrophy = null;
  }

  viewUpgradeDetails(
    upgrade: Upgrade | ClickUpgrade | PrestigeUpgrade,
    type: 'auto' | 'click' | 'prestige'
  ): void {
    this.selectedUpgrade = upgrade;
    this.selectedUpgradeType = type;
    this.showUpgradeDetailsModal = true;
  }

  closeUpgradeDetailsModal(): void {
    this.showUpgradeDetailsModal = false;
    this.selectedUpgrade = null;
    this.selectedUpgradeType = null;
  }

  private checkTrophyProgress(
    currentTotalEssence: number,
    currentTotalManualClicks: number,
    currentHighestCombo: number,
    currentPrestigeLevel: number,
    currentPrestigeEssence: number,
    currentGlobalMultiplier: number
  ) {
    const conditions = this.trophyService.getTrophyConditions();
    const state: TrophyCheckState = {
      totalEssence: currentTotalEssence,
      totalManualClicks: currentTotalManualClicks,
      highestCombo: currentHighestCombo,
      prestigeLevel: currentPrestigeLevel,
      globalMultiplier: currentGlobalMultiplier,
      upgrades: this.upgradesList().map((u) => ({
        name: u.name,
        amount: u.amount,
      })),
      clickUpgrades: this.clickUpgradesList().map((u) => ({
        name: u.name,
        amount: u.amount,
      })),
      prestigeUpgrades: this.prestigeUpgradesList().map((u) => ({
        name: u.name,
        amount: u.amount,
        type: u.type,
      })),
      allTrophies: this.trophiesList().map((t) => ({
        title: t.title,
        earned: t.earned,
      })),
    };

    this.trophiesList().forEach((trophy) => {
      if (!trophy.earned) {
        const check = conditions.get(trophy.title);
        if (check && check(state)) {
          this.unlockTrophy(trophy.title);
        }
      }
    });
  }

  unlockTrophy(title: string) {
    this.trophiesList.update((currentTrophies) => {
      const updatedTrophies = [...currentTrophies];
      const trophy = updatedTrophies.find((t) => t.title === title);

      if (trophy && !trophy.earned) {
        trophy.earned = true;
        this.playTrophyChime();
        this.triggerTrophyFanfare(trophy.icon, trophy.title);
        return updatedTrophies;
      }
      return currentTrophies;
    });
  }

  trackByToastId(index: number, toast: Toast): number {
    return toast.id;
  }
}
