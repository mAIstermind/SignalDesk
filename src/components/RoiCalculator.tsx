import { useState } from 'react';

interface RoiCalculatorProps {
  onStartFree: () => void;
}

export function RoiCalculator({ onStartFree }: RoiCalculatorProps) {
  const [retainerValue, setRetainerValue] = useState(4500);
  const [pitchesPerMonth, setPitchesPerMonth] = useState(6);
  const [closeRatePct, setCloseRatePct] = useState(20);

  const avgWonPerMonth = (pitchesPerMonth * closeRatePct) / 100;
  const monthlyAddedRevenue = Math.round(avgWonPerMonth * retainerValue);
  // Assuming a conservative 6-month average client retention / project value
  const sixMonthContractValue = monthlyAddedRevenue * 6;
  const soloAnnualCost = 79 * 12;
  const roiMultiple = Math.max(1, Math.round(sixMonthContractValue / soloAnnualCost));

  return (
    <section className="border-b border-slate-200 bg-white">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 lg:py-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5 space-y-3">
            <p className="text-xs font-semibold text-blue-700">Pipeline Math</p>
            <h2
              className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950"
              style={{ textWrap: 'balance' }}
            >
              Calculate what closing one extra agency client pays back.
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Adjust your typical retainer or project fee, monthly pitches sent, and close rate to
              estimate the pipeline return against a $79/mo Solo plan.
            </p>
          </div>

          <div className="lg:col-span-7 bg-[#F8F9FA] border border-slate-200 rounded-lg p-6 sm:p-8 space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="roi-retainer" className="text-xs font-semibold text-slate-700">
                    Avg Deal / Retainer
                  </label>
                  <span className="font-mono text-sm font-bold text-slate-950 tabular-nums">
                    ${retainerValue.toLocaleString()}
                  </span>
                </div>
                <input
                  id="roi-retainer"
                  type="range"
                  min={1500}
                  max={15000}
                  step={500}
                  value={retainerValue}
                  onChange={(e) => setRetainerValue(Number(e.target.value))}
                  className="mt-2 w-full accent-blue-700"
                />
              </div>

              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="roi-pitches" className="text-xs font-semibold text-slate-700">
                    Pitches / Month
                  </label>
                  <span className="font-mono text-sm font-bold text-slate-950 tabular-nums">
                    {pitchesPerMonth}
                  </span>
                </div>
                <input
                  id="roi-pitches"
                  type="range"
                  min={2}
                  max={15}
                  step={1}
                  value={pitchesPerMonth}
                  onChange={(e) => setPitchesPerMonth(Number(e.target.value))}
                  className="mt-2 w-full accent-blue-700"
                />
              </div>

              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="roi-close" className="text-xs font-semibold text-slate-700">
                    Close Rate
                  </label>
                  <span className="font-mono text-sm font-bold text-slate-950 tabular-nums">
                    {closeRatePct}%
                  </span>
                </div>
                <input
                  id="roi-close"
                  type="range"
                  min={10}
                  max={45}
                  step={5}
                  value={closeRatePct}
                  onChange={(e) => setCloseRatePct(Number(e.target.value))}
                  className="mt-2 w-full accent-blue-700"
                />
              </div>
            </div>

            <div className="pt-6 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-6 items-end">
              <div>
                <div className="text-xs text-slate-500">Est. New Monthly Revenue</div>
                <div className="mt-1 font-mono text-2xl font-bold text-slate-950 tabular-nums">
                  ${monthlyAddedRevenue.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">6-Month Client Value</div>
                <div className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                  ${sixMonthContractValue.toLocaleString()}
                </div>
              </div>
              <div className="flex flex-col sm:items-end gap-2">
                <div className="text-xs text-slate-500">
                  vs. Solo ($948/yr):{' '}
                  <strong className="font-mono text-blue-700 tabular-nums">{roiMultiple}x</strong>
                </div>
                <button
                  type="button"
                  onClick={onStartFree}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap"
                >
                  Inspect Free Sample First
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
