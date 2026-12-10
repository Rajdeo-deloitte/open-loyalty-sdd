import { signInAction } from '../actions';
import { auth } from '../../auth';
import { AdminDashboard } from './admin-dashboard';

export default async function AdminPage() {
  const session = await auth();
  if (!session) {
    return (
      <main>
        <h1>Program administration</h1>
        <p>Sign in with the local demo program-admin account.</p>
        <form action={signInAction}><button type="submit">Sign in</button></form>
      </main>
    );
  }
  if (!session.user.roles.includes('program-admin')) {
    return <main><h1>Program administration</h1><p className="error">This account is not authorized as a program administrator.</p></main>;
  }
  return <AdminDashboard />;
}
