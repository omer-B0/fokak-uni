import { useEffect, useState } from 'react';
import { formatSettingValue, parseSettingInput, poundsToMinor } from '@fokak/shared';
import { AdminApiError, adminApiGet, adminApiPut } from '../../lib/adminApiClient';
import { describeAdminError } from '../../lib/adminErrors';
import { formatMoney } from '../../lib/formatMoney';
import { Button, ErrorMessage, LoadingState, PageHeader, Panel, Table, Td, Th, Thead, Tr } from '../../components/admin/AdminUI';
import { useAdminToast } from '../../components/admin/Toast';

// Spec §15/§16. "Editable assumptions, not hardcoded facts" — stored as plain settings keys. The break-even math
// itself is pure client-side arithmetic from these assumptions plus a per-scenario contribution margin — nothing here
// is persisted beyond the assumption values.
//
// MONEY IS PIASTRES, TYPED IN POUNDS (owner, 2026-10-09). The amounts used to be stored AS TYPED (pounds) in keys the
// rest of the system treats as piastres, then shown with formatMoney (which divides by 100) — so "Revenue needed"
// read 100× too small: EGP 600 a month instead of EGP 60,000. Now the fields take pounds and are converted on the
// digits (poundsToMinor), stored in piastres, and every figure below is worked out in piastres. The five save ALL OR
// NOTHING (PUT /admin/settings), each refusal named against its own field; an empty field is saved as "not set".

const ASSUMPTIONS = [
  { field: 'fixedOpexMinor', key: 'planning.fixedOpexMinor', label: 'Fixed monthly OPEX (EGP)', step: '1', max: undefined },
  { field: 'boothRentMinor', key: 'planning.boothRentMinor', label: 'Booth rent (EGP)', step: '1', max: undefined },
  { field: 'operatingDaysPerMonth', key: 'planning.operatingDaysPerMonth', label: 'Operating days/month', step: '1', max: '31' },
  { field: 'operatingHoursPerDay', key: 'planning.operatingHoursPerDay', label: 'Operating hours/day', step: '0.5', max: '24' },
  { field: 'avgOrderValueMinor', key: 'planning.avgOrderValueMinor', label: 'Average order value (EGP)', step: '0.01', max: undefined },
] as const;

type AssumptionField = (typeof ASSUMPTIONS)[number]['field'];
type Assumptions = Record<AssumptionField, string>;

type Scenario = { label: string; contributionMarginPercent: string };

const EMPTY: Assumptions = {
  fixedOpexMinor: '',
  boothRentMinor: '',
  operatingDaysPerMonth: '',
  operatingHoursPerDay: '',
  avgOrderValueMinor: '',
};

async function loadSetting(key: string): Promise<unknown> {
  try {
    const data = await adminApiGet<{ value: unknown }>(`/admin/settings/${key}`);
    return data.value;
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 404) return null;
    throw err;
  }
}

export default function BreakEvenCalculatorPage() {
  const toast = useAdminToast();
  const [assumptions, setAssumptions] = useState<Assumptions>(EMPTY);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<AssumptionField, string>>>({});
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [scenarios, setScenarios] = useState<Scenario[]>([
    { label: 'Conservative', contributionMarginPercent: '50' },
    { label: 'Base', contributionMarginPercent: '63' },
    { label: 'Strong', contributionMarginPercent: '75' },
  ]);

  useEffect(() => {
    async function load() {
      try {
        const entries = await Promise.all(
          ASSUMPTIONS.map(async ({ field, key }) => {
            const value = await loadSetting(key);
            // A stored amount (piastres) comes back as pounds, the way it is typed.
            return [field, value === null ? '' : formatSettingValue(value, key)] as const;
          }),
        );
        setAssumptions(Object.fromEntries(entries) as Assumptions);
      } catch {
        setError("Couldn't load planning assumptions.");
      } finally {
        setLoaded(true);
      }
    }
    load();
  }, []);

  async function handleSaveAssumptions(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const values: Record<string, unknown> = {};
    const problems: Partial<Record<AssumptionField, string>> = {};
    for (const { field, key } of ASSUMPTIONS) {
      const typed = assumptions[field].trim();
      if (typed === '') {
        values[key] = null; // not set
        continue;
      }
      const parsed = parseSettingInput(key, typed);
      if (parsed.ok) values[key] = parsed.value;
      else problems[field] = parsed.message;
    }
    setFieldErrors(problems);
    if (Object.keys(problems).length > 0) {
      setError('Nothing was saved — fix the highlighted field and save again.');
      return;
    }
    try {
      await adminApiPut('/admin/settings', { values });
      toast.success('Assumptions saved.');
    } catch (err) {
      setError(describeAdminError(err, 'Saving failed. Nothing was saved.'));
    }
  }

  // Everything below is in PIASTRES (money) or plain numbers, worked out from what is on screen.
  const minor = (field: AssumptionField) => poundsToMinor(assumptions[field]) ?? 0;
  const fixedOpexMinor = minor('fixedOpexMinor') + minor('boothRentMinor');
  const operatingDays = Number(assumptions.operatingDaysPerMonth) || 0;
  const operatingHours = Number(assumptions.operatingHoursPerDay) || 0;
  const avgOrderValueMinor = minor('avgOrderValueMinor');

  function computeScenario(scenario: Scenario) {
    const margin = Number(scenario.contributionMarginPercent) / 100;
    if (!margin || margin <= 0) return null;
    const revenuePerMonthMinor = fixedOpexMinor / margin;
    const revenuePerDayMinor = operatingDays > 0 ? revenuePerMonthMinor / operatingDays : null;
    const transactionsPerDay = revenuePerDayMinor !== null && avgOrderValueMinor > 0 ? revenuePerDayMinor / avgOrderValueMinor : null;
    const transactionsPerHour = transactionsPerDay !== null && operatingHours > 0 ? transactionsPerDay / operatingHours : null;
    return { revenuePerMonthMinor, revenuePerDayMinor, transactionsPerDay, transactionsPerHour };
  }

  if (!loaded) return <LoadingState />;

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Break-Even Calculator"
        description="Planning assumptions below are editable, not hardcoded — save them once and every scenario uses the same fixed-cost/operating figures, varying only by contribution margin."
      />

      <Panel className="mb-6">
      <form onSubmit={handleSaveAssumptions} className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3" noValidate>
        {ASSUMPTIONS.map(({ field, label, step, max }) => (
          <label key={field}>
            <span className="mb-1 block font-medium">{label}</span>
            <input
              type="number"
              step={step}
              min="0"
              max={max}
              value={assumptions[field]}
              aria-invalid={fieldErrors[field] ? true : undefined}
              onChange={(e) => {
                const value = e.target.value;
                setAssumptions((prev) => ({ ...prev, [field]: value }));
                setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
              }}
              className={`w-full rounded border px-2 py-1 ${fieldErrors[field] ? 'border-red-600' : ''}`}
            />
            {fieldErrors[field] && <span className="mt-1 block text-xs text-red-700">{fieldErrors[field]}</span>}
          </label>
        ))}
        <div className="flex items-end">
          <Button type="submit">Save assumptions</Button>
        </div>
      </form>
      </Panel>
      {error && <div className="mb-4"><ErrorMessage>{error}</ErrorMessage></div>}

      <Panel className="p-0">
      <Table>
        <Thead>
          <tr>
            <Th> </Th>
            {scenarios.map((scenario, index) => (
              <Th key={scenario.label} align="right">
                {scenario.label}
                <div className="mt-1 flex items-center justify-end gap-1 font-normal normal-case tracking-normal">
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    max="99.9"
                    value={scenario.contributionMarginPercent}
                    onChange={(e) =>
                      setScenarios((prev) =>
                        prev.map((s, i) => (i === index ? { ...s, contributionMarginPercent: e.target.value } : s)),
                      )
                    }
                    className="w-16 rounded border px-1 py-0.5 text-xs"
                  />
                  <span className="text-xs">% margin</span>
                </div>
              </Th>
            ))}
          </tr>
        </Thead>
        <tbody>
          <Tr>
            <Td className="font-medium">Revenue needed / month</Td>
            {scenarios.map((scenario) => {
              const result = computeScenario(scenario);
              return (
                <Td key={scenario.label} align="right">
                  {result ? formatMoney(Math.round(result.revenuePerMonthMinor), 'en') : '—'}
                </Td>
              );
            })}
          </Tr>
          <Tr>
            <Td className="font-medium">Revenue needed / day</Td>
            {scenarios.map((scenario) => {
              const result = computeScenario(scenario);
              return (
                <Td key={scenario.label} align="right">
                  {result?.revenuePerDayMinor !== null && result?.revenuePerDayMinor !== undefined
                    ? formatMoney(Math.round(result.revenuePerDayMinor), 'en')
                    : '—'}
                </Td>
              );
            })}
          </Tr>
          <Tr>
            <Td className="font-medium">Transactions / day</Td>
            {scenarios.map((scenario) => {
              const result = computeScenario(scenario);
              return (
                <Td key={scenario.label} align="right">
                  {result?.transactionsPerDay !== null && result?.transactionsPerDay !== undefined
                    ? result.transactionsPerDay.toFixed(1)
                    : '—'}
                </Td>
              );
            })}
          </Tr>
          <Tr>
            <Td className="font-medium">Transactions / hour</Td>
            {scenarios.map((scenario) => {
              const result = computeScenario(scenario);
              return (
                <Td key={scenario.label} align="right">
                  {result?.transactionsPerHour !== null && result?.transactionsPerHour !== undefined
                    ? result.transactionsPerHour.toFixed(2)
                    : '—'}
                </Td>
              );
            })}
          </Tr>
        </tbody>
      </Table>
      </Panel>
    </div>
  );
}
