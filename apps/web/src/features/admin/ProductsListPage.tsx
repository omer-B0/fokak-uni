import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminApiDelete, adminApiGet, adminApiPatch, adminApiPost } from '../../lib/adminApiClient';
import { blockedMessage, deleteLossMessage, type ProductDeleteImpact } from './productDelete';
import { groupProducts, type ListCategory, type ListProduct, type StatusFilter } from './productGroups';
import { extractErrorMessage } from '../../lib/adminErrors';
import {
  Badge,
  Button,
  FieldButton,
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
import { useConfirm } from '../../components/admin/ConfirmDialog';
import { useAdminToast } from '../../components/admin/Toast';

type AdminProduct = ListProduct;

// At a glance (2026-09-29): Active green, Draft amber, Archived grey — archived is not an error, it is retired, and
// its row is dimmed as well. It used to be red, which read as something broken.
function productStatusTone(status: AdminProduct['status']) {
  if (status === 'ACTIVE') return 'success' as const;
  if (status === 'DRAFT') return 'warning' as const;
  return 'neutral' as const;
}

export default function ProductsListPage() {
  const confirm = useConfirm();
  const toast = useAdminToast();
  const [products, setProducts] = useState<AdminProduct[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nameEn, setNameEn] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [slug, setSlug] = useState('');
  // Asked for when ADDING a product (2026-09-29): a product created without one shows in no menu section.
  const [categoryId, setCategoryId] = useState('');
  const [categories, setCategories] = useState<ListCategory[]>([]);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [hideArchived, setHideArchived] = useState(false);
  const [search, setSearch] = useState('');

  async function load() {
    try {
      const data = await adminApiGet<{ items: AdminProduct[] }>('/admin/products');
      setProducts(data.items);
    } catch {
      setError("Couldn't load products.");
    }
    adminApiGet<{ items: ListCategory[] }>('/admin/categories')
      .then((data) => setCategories(Array.isArray(data?.items) ? data.items : []))
      .catch(() => {});
  }

  useEffect(() => {
    load();
  }, []);

  const groups = products ? groupProducts(products, categories, { status: statusFilter, hideArchived, search }) : [];
  const counts = { ACTIVE: 0, DRAFT: 0, ARCHIVED: 0 };
  for (const product of products ?? []) counts[product.status] += 1;

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await adminApiPost('/admin/products', { nameEn, nameAr, slug, status: 'DRAFT', categoryId: categoryId || null });
      setNameEn('');
      setNameAr('');
      setSlug('');
      setCategoryId('');
      await load();
      toast.success('Product created.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to create product — check the slug is unique.'));
    }
  }

  async function handleDelete(product: AdminProduct) {
    setError(null);
    // Ask first: a product with history cannot be deleted, and the answer should name what holds it.
    let impact: ProductDeleteImpact;
    try {
      impact = await adminApiGet<ProductDeleteImpact>(`/admin/products/${product.id}/delete-impact`);
    } catch (err) {
      setError(extractErrorMessage(err, "Couldn't check whether this product can be deleted. Nothing was deleted."));
      return;
    }
    if (!impact.deletable) {
      const message = blockedMessage(impact);
      const archive = await confirm({
        title: `"${product.nameEn}" can't be deleted`,
        description: message.en,
        descriptionAr: message.ar,
        confirmLabel: product.status === 'ARCHIVED' ? 'OK' : 'Archive it instead',
        cancelLabel: 'Close',
        tone: 'neutral',
      });
      if (archive && product.status !== 'ARCHIVED') {
        try {
          await adminApiPatch(`/admin/products/${product.id}`, { status: 'ARCHIVED' });
          await load();
          toast.success('Archived — it is off the menu and its history is kept.');
        } catch (err) {
          setError(extractErrorMessage(err, 'Archiving failed. Nothing was changed.'));
        }
      }
      return;
    }
    const loss = deleteLossMessage(impact);
    const ok = await confirm({
      title: `Delete "${product.nameEn}"?`,
      description: loss.en,
      descriptionAr: loss.ar,
      confirmLabel: 'Delete product',
      tone: 'danger',
    });
    if (!ok) return;
    setError(null);
    try {
      await adminApiDelete(`/admin/products/${product.id}`);
      await load();
      toast.success('Product deleted.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to delete product.'));
    }
  }

  return (
    <div>
      <PageHeader title="Products" />

      <Panel className="mb-6">
        <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-2 text-sm">
          <label>
            <span className="mb-1 block font-medium">Name (EN)</span>
            <input
              required
              value={nameEn}
              onChange={(event) => setNameEn(event.target.value)}
              className="rounded border px-2 py-1"
            />
          </label>
          <label>
            <span className="mb-1 block font-medium">Name (AR)</span>
            <input
              required
              value={nameAr}
              onChange={(event) => setNameAr(event.target.value)}
              className="rounded border px-2 py-1"
            />
          </label>
          <label>
            <span className="mb-1 block font-medium">Slug</span>
            <input
              required
              value={slug}
              onChange={(event) => setSlug(event.target.value)}
              className="rounded border px-2 py-1"
            />
          </label>
          <label>
            <span className="mb-1 block font-medium">Category</span>
            <select
              required
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              className="rounded border px-2 py-1"
            >
              <option value="" disabled>
                Choose…
              </option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.nameEn}
                </option>
              ))}
            </select>
          </label>
          <FieldButton type="submit">Add product</FieldButton>
          <p className="w-full text-xs text-gray-500">
            New products start as DRAFT. The category decides the menu section, its colour and its team.
          </p>
        </form>
      </Panel>

      {products && (
        <div className="mb-3 flex flex-wrap items-center gap-3 text-sm" role="group" aria-label="Filter products">
          <label className="flex items-center gap-2">
            <span className="font-medium">Status</span>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)} className="rounded border px-2 py-1">
              <option value="ALL">All</option>
              <option value="ACTIVE">Active</option>
              <option value="DRAFT">Draft</option>
              <option value="ARCHIVED">Archived</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={hideArchived} onChange={(event) => setHideArchived(event.target.checked)} />
            <span className="font-medium">Hide archived</span>
          </label>
          <label className="flex items-center gap-2">
            <span className="font-medium">Search</span>
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or slug" className="w-48 rounded border px-2 py-1" />
          </label>
          <span className="text-gray-500">
            {counts.ACTIVE} active · {counts.DRAFT} draft · {counts.ARCHIVED} archived
          </span>
        </div>
      )}

      {error && <div className="mb-4"><ErrorMessage>{error}</ErrorMessage></div>}
      {products === null && !error && <LoadingState />}

      {products && (
        <Panel className="p-0">
          <Table>
            <Thead>
              <tr>
                <Th>Name</Th>
                <Th>Slug</Th>
                <Th>Status</Th>
                <Th align="center">Box eligible</Th>
                <Th align="right"> </Th>
              </tr>
            </Thead>
            {groups.map((group) => (
            <tbody key={group.key}>
              <tr>
                <th colSpan={5} scope="colgroup" className="bg-gray-50 px-4 py-2 text-start text-xs font-semibold uppercase tracking-wide text-gray-700">
                  {group.name} · {group.products.length}
                </th>
              </tr>
              {group.products.map((product) => (
                <Tr key={product.id} muted={product.status === 'ARCHIVED'}>
                  <Td>
                    <Link to={`/admin/products/${product.id}`} className="font-medium text-blue-600 hover:underline">
                      {product.nameEn}
                    </Link>
                  </Td>
                  <Td className="text-gray-500">{product.slug}</Td>
                  <Td>
                    <Badge tone={productStatusTone(product.status)}>{product.status}</Badge>
                  </Td>
                  <Td align="center">{product.isBoxEligible ? 'Yes' : 'No'}</Td>
                  <Td align="right">
                    <Button variant="danger" className="!px-2 !py-1 !text-xs" onClick={() => handleDelete(product)}>
                      Delete
                    </Button>
                  </Td>
                </Tr>
              ))}
            </tbody>
            ))}
            {groups.length === 0 && (
              <tbody>
                <TableEmptyRow colSpan={5}>{products.length === 0 ? 'No products yet.' : 'No product matches these filters.'}</TableEmptyRow>
              </tbody>
            )}
          </Table>
        </Panel>
      )}
    </div>
  );
}
