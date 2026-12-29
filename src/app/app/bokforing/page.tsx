import { redirect } from 'next/navigation';

/**
 * Bokföring heter Underlag sedan 2026-11-21. Gamla länkar och tillbaka-knappar
 * i det manuella flödet (/bokforing/manuell) hamnar där.
 */
export default function BokforingPage() {
  redirect('/underlag');
}
