import { LanguageProvider } from './i18n/provider';
import AppRouter from './router';
import { CartProvider } from './stores/cart';
import { TeamProvider } from './stores/team';
import { CustomerAuthProvider } from './stores/customerAuth';

export default function App() {
  return (
    <LanguageProvider>
      <CartProvider>
        <TeamProvider>
          {/* Wraps the WHOLE storefront, including the admin and POS trees, so one mount answers
              "is anyone signed in" for every page. `signed-out` is an ordinary state and nothing
              redirects because of it — an account is optional everywhere (decision #7, revised). */}
          <CustomerAuthProvider>
            <AppRouter />
          </CustomerAuthProvider>
        </TeamProvider>
      </CartProvider>
    </LanguageProvider>
  );
}
