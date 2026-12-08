import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminApiGet, adminApiPost } from '../../lib/adminApiClient';
import { extractErrorMessage } from '../../lib/adminErrors';
import { ErrorMessage, FieldButton, LoadingState, PageHeader, Panel } from '../../components/admin/AdminUI';
import { useAdminToast } from '../../components/admin/Toast';

type RecipeListItem = {
  id: string;
  productId: string;
  flavorVariantId: string | null;
  name: string;
  productNameEn: string;
};

type AdminProduct = { id: string; nameEn: string };

export default function RecipesPage() {
  const toast = useAdminToast();
  const [recipes, setRecipes] = useState<RecipeListItem[] | null>(null);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [productId, setProductId] = useState('');

  async function load() {
    try {
      const [recipesData, productsData] = await Promise.all([
        adminApiGet<{ items: RecipeListItem[] }>('/admin/recipes'),
        adminApiGet<{ items: AdminProduct[] }>('/admin/products'),
      ]);
      setRecipes(recipesData.items);
      setProducts(productsData.items);
      if (!productId && productsData.items.length > 0) setProductId(productsData.items[0]!.id);
    } catch {
      setError("Couldn't load recipes.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await adminApiPost('/admin/recipes', { name, productId });
      setName('');
      await load();
      toast.success('Recipe created.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to add recipe.'));
    }
  }

  return (
    <div>
      <PageHeader title="Recipes" />

      <Panel className="mb-6">
        <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-2 text-sm">
          <label>
            <span className="mb-1 block font-medium">Recipe name</span>
            <input required value={name} onChange={(e) => setName(e.target.value)} className="rounded border px-2 py-1" />
          </label>
          <label>
            <span className="mb-1 block font-medium">Product</span>
            <select value={productId} onChange={(e) => setProductId(e.target.value)} className="rounded border px-2 py-1">
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nameEn}
                </option>
              ))}
            </select>
          </label>
          <FieldButton type="submit" disabled={!productId}>
            Add recipe
          </FieldButton>
        </form>
      </Panel>

      {error && <div className="mb-4"><ErrorMessage>{error}</ErrorMessage></div>}
      {recipes === null && !error && <LoadingState />}

      {recipes && (
        <Panel>
          <ul className="space-y-2 text-sm">
            {recipes.map((recipe) => (
              <li key={recipe.id} className="rounded-md border border-gray-100 p-2">
                <Link to={`/admin/recipes/${recipe.id}`} className="font-medium text-blue-600 hover:underline">
                  {recipe.name}
                </Link>
                <span className="ml-2 text-xs text-gray-500">({recipe.productNameEn})</span>
              </li>
            ))}
            {recipes.length === 0 && <li className="text-center text-gray-400">No recipes yet.</li>}
          </ul>
        </Panel>
      )}
    </div>
  );
}
