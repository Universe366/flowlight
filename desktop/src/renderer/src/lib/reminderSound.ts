/** 任务/倒计时/专注到点的提示音：三音一组，重复两轮，避免一声提示被忽略。 */
export function playReminderChime(): void {
  if (typeof window === 'undefined' || typeof window.AudioContext === 'undefined') return;
  try {
    const context = new window.AudioContext();
    const now = context.currentTime;
    const notes = [880, 1174.66, 1567.98];
    for (let round = 0; round < 2; round += 1) {
      notes.forEach((frequency, index) => {
        const start = now + round * 1.25 + index * 0.2;
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(0.18, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start(start);
        oscillator.stop(start + 0.5);
      });
    }
    void context.resume();
    window.setTimeout(() => void context.close(), 3200);
  } catch {
    // 音频不可用时由主进程蜂鸣兜底
  }
}
