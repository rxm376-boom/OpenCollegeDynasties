import SignIn from '../../components/account/sign-in';
export const metadata = { title: 'Sign in | College Dynasties' };
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ return_to?: string; error?: string }>;
}) {
  const query = await searchParams;
  return <SignIn returnTo={query.return_to || '/'} error={query.error} />;
}
