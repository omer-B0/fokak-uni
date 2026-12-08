import { Outlet } from 'react-router-dom';
import RouteTransition from './RouteTransition';

// The router's root: every route renders inside it, so the transition overlay outlives any one page
// (each page mounts its own <Layout>, which is remounted on every navigation).
export default function RootLayout() {
  return (
    <>
      <Outlet />
      <RouteTransition />
    </>
  );
}
