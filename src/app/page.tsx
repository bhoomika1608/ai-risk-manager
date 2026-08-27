import { redirect } from 'next/navigation';

/** The console has no separate landing page; signed-in operators start at their work. */
export default function RootPage() {
  redirect('/overview');
}
