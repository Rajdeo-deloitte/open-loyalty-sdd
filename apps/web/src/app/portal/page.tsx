import { signInAction } from '../actions';
import { auth } from '../../auth';
import { PortalDashboard } from './portal-dashboard';

export default async function PortalPage() {
  const session = await auth();
  if (!session) {
    return (
      <main>
        <h1>OpenLoyalty member portal</h1>
        <p>Sign in with the local demo member account to view your wallet and rewards.</p>
        <form action={signInAction}><button type="submit">Sign in</button></form>
      </main>
    );
  }
  if (!session.user.roles.includes('member')) {
    return <main><h1>Member portal</h1><p className="error">This account is not authorized as a member.</p></main>;
  }
  return <PortalDashboard email={session.user.email ?? 'Member'} />;
}
