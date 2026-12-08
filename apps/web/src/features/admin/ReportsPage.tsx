import { useEffect, useState } from 'react';
import { adminApiGet } from '../../lib/adminApiClient';
import { formatMoney } from '../../lib/formatMoney';
import {
  ErrorMessage,
  LoadingState,
  PageHeader,
  Panel,
  Table,
  TableEmptyRow,
  Td,
  Th,
  Thead,
  Tr,
} from '../../components/admin/AdminUI';
import { formatMonth } from '../../lib/formatDate';

type ProfitabilityRow = {
  flavorVariantId: string;
  nameEn: string;
  productNameEn: string;
  sellingPriceMinor: number;
  hasRecipe: boolean;
  ingredientCostMinor: number | null;
  packagingCostMinor: number;
  totalCostMinor: number | null;
  grossProfitMinor: number | null;
  grossMarginBps: number | null;
  costError: string | null;
};

type ExpenseCategoryRow = { categoryId: string; categoryName: string; isEquipment: boolean; totalMinor: number };
type ReceivableRow = {
  id: string;
  orderNumber: string;
  customerName: string | null;
  totalMinor: number;
  collectedMinor: number;
  outstandingMinor: number;
  daysOutstanding: number;
};
type CashFlowRow = {
  month: string;
  fundingMinor: number;
  collectionsMinor: number;
  expensesMinor: number;
  potExpensesMinor: number;
  reimbursementsMinor: number;
  netMinor: number;
};

export default function ReportsPage() {
  const [profitability, setProfitability] = useState<ProfitabilityRow[] | null>(null);
  const [expensesByCategory, setExpensesByCategory] = useState<ExpenseCategoryRow[] | null>(null);
  const [receivables, setReceivables] = useState<ReceivableRow[] | null>(null);
  const [cashFlow, setCashFlow] = useState<CashFlowRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      adminApiGet<{ items: ProfitabilityRow[] }>('/admin/reports/product-profitability'),
      adminApiGet<{ items: ExpenseCategoryRow[] }>('/admin/reports/expenses-by-category'),
      adminApiGet<{ items: ReceivableRow[] }>('/admin/reports/receivables-aging'),
      adminApiGet<{ items: CashFlowRow[] }>('/admin/reports/cash-flow'),
    ])
      .then(([profitabilityData, expensesData, receivablesData, cashFlowData]) => {
        setProfitability(profitabilityData.items);
        setExpensesByCategory(expensesData.items);
        setReceivables(receivablesData.items);
        setCashFlow(cashFlowData.items);
      })
      .catch(() => setError("Couldn't load reports."));
  }, []);

  if (error) {
    return <ErrorMessage>{error}</ErrorMessage>;
  }

  return (
    <div>
      <PageHeader title="Reports" />

      <Panel className="mb-6 p-0">
        <h2 className="px-5 pt-5 text-sm font-semibold text-gray-500">Profitability by product</h2>
        {profitability === null ? (
          <div className="p-5">
            <LoadingState />
          </div>
        ) : (
          <div className="mt-2">
            <Table>
              <Thead>
                <tr>
                  <Th>Product</Th>
                  <Th align="right">Selling price</Th>
                  <Th align="right">Ingredient cost</Th>
                  <Th align="right">Packaging cost</Th>
                  <Th align="right">Contribution</Th>
                  <Th align="right">Margin</Th>
                </tr>
              </Thead>
              <tbody>
                {profitability.map((row) => (
                  <Tr key={row.flavorVariantId}>
                    <Td>
                      {row.productNameEn} — {row.nameEn}
                    </Td>
                    <Td align="right">{formatMoney(row.sellingPriceMinor, 'en')}</Td>
                    <Td align="right">{row.ingredientCostMinor !== null ? formatMoney(row.ingredientCostMinor, 'en') : '—'}</Td>
                    <Td align="right">{formatMoney(row.packagingCostMinor, 'en')}</Td>
                    <Td align="right">{row.grossProfitMinor !== null ? formatMoney(row.grossProfitMinor, 'en') : '—'}</Td>
                    <Td align="right">
                      {row.grossMarginBps !== null ? `${(row.grossMarginBps / 100).toFixed(1)}%` : row.costError ?? 'No recipe'}
                    </Td>
                  </Tr>
                ))}
                {profitability.length === 0 && <TableEmptyRow colSpan={6}>No active products.</TableEmptyRow>}
              </tbody>
            </Table>
          </div>
        )}
      </Panel>

      <Panel className="mb-6 p-0">
        <h2 className="px-5 pt-5 text-sm font-semibold text-gray-500">Expenses by category</h2>
        {expensesByCategory === null ? (
          <div className="p-5">
            <LoadingState />
          </div>
        ) : (
          <div className="mt-2">
            <Table>
              <Thead>
                <tr>
                  <Th>Category</Th>
                  <Th align="right">Total</Th>
                </tr>
              </Thead>
              <tbody>
                {expensesByCategory.map((row) => (
                  <Tr key={row.categoryId}>
                    <Td>
                      {row.categoryName}
                      {row.isEquipment && <span className="ml-2 text-xs text-gray-500">(equipment — excluded from COGS)</span>}
                    </Td>
                    <Td align="right">{formatMoney(row.totalMinor, 'en')}</Td>
                  </Tr>
                ))}
                {expensesByCategory.length === 0 && <TableEmptyRow colSpan={2}>No expenses recorded.</TableEmptyRow>}
              </tbody>
            </Table>
          </div>
        )}
      </Panel>

      <Panel className="mb-6 p-0">
        <h2 className="px-5 pt-5 text-sm font-semibold text-gray-500">Receivables aging</h2>
        {receivables === null ? (
          <div className="p-5">
            <LoadingState />
          </div>
        ) : (
          <div className="mt-2">
            <Table>
              <Thead>
                <tr>
                  <Th>Order</Th>
                  <Th>Customer</Th>
                  <Th align="right">Total</Th>
                  <Th align="right">Collected</Th>
                  <Th align="right">Outstanding</Th>
                  <Th align="right">Days outstanding</Th>
                </tr>
              </Thead>
              <tbody>
                {receivables.map((row) => (
                  <Tr key={row.id}>
                    <Td>{row.orderNumber}</Td>
                    <Td>{row.customerName ?? '—'}</Td>
                    <Td align="right">{formatMoney(row.totalMinor, 'en')}</Td>
                    <Td align="right">{formatMoney(row.collectedMinor, 'en')}</Td>
                    <Td align="right" className="font-medium">
                      {formatMoney(row.outstandingMinor, 'en')}
                    </Td>
                    <Td align="right">{row.daysOutstanding}</Td>
                  </Tr>
                ))}
                {receivables.length === 0 && <TableEmptyRow colSpan={6}>Nothing outstanding.</TableEmptyRow>}
              </tbody>
            </Table>
          </div>
        )}
      </Panel>

      <Panel className="p-0">
        <h2 className="px-5 pt-5 text-sm font-semibold text-gray-500">Cash flow by month</h2>
        {cashFlow === null ? (
          <div className="p-5">
            <LoadingState />
          </div>
        ) : (
          <div className="mt-2">
            <Table>
              <Thead>
                <tr>
                  <Th>Month</Th>
                  <Th align="right">Funding</Th>
                  <Th align="right">Collections</Th>
                  <Th align="right">Expenses (all)</Th>
                  <Th align="right">Paid from the pot</Th>
                  <Th align="right">Reimbursed</Th>
                  <Th align="right">Net (pot)</Th>
                </tr>
              </Thead>
              <tbody>
                {cashFlow.map((row) => (
                  <Tr key={row.month}>
                    <Td>{formatMonth(row.month)}</Td>
                    <Td align="right">{formatMoney(row.fundingMinor, 'en')}</Td>
                    <Td align="right">{formatMoney(row.collectionsMinor, 'en')}</Td>
                    <Td align="right">{formatMoney(row.expensesMinor, 'en')}</Td>
                    <Td align="right">{formatMoney(row.potExpensesMinor, 'en')}</Td>
                    <Td align="right">{formatMoney(row.reimbursementsMinor, 'en')}</Td>
                    <Td align="right" className="font-medium">
                      {formatMoney(row.netMinor, 'en')}
                    </Td>
                  </Tr>
                ))}
                {cashFlow.length === 0 && <TableEmptyRow colSpan={7}>No activity yet.</TableEmptyRow>}
              </tbody>
            </Table>
          </div>
        )}
      </Panel>
    </div>
  );
}
