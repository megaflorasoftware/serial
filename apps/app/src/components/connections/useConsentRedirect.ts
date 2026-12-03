import { useEffect, useState } from "react";

/**
 * Hands the browser to the authorization server's consent screen. Controls
 * stay locked until the navigation happens, and Back restores them if the
 * user abandons consent and the browser kept this page.
 */
export function useConsentRedirect() {
  const [redirecting, setRedirecting] = useState(false);
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setRedirecting(false);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);
  return {
    redirecting,
    redirectToConsent(consentUrl: string) {
      setRedirecting(true);
      window.location.assign(consentUrl);
    },
  };
}
