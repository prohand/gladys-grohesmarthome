// -----------------------------------------------------------------------------
// What the Configuration screen says about the GROHE connection: the status
// line (`setConnectionStatus`) and the report of the "Test the connection"
// button. Every text is `{ en, fr, de, es }`.
// -----------------------------------------------------------------------------

import { TYPE_NAMES } from './grohe/appliances.js';
import { localize, pick } from './i18n.js';

/**
 * Why the cloud could not be read, for the user.
 *
 * @param {Error & {kind?: string, status?: number}} err
 */
export function describeError(err) {
  if (err?.kind === 'auth') {
    if (/missing/i.test(err.message)) {
      return {
        en: 'Enter the e-mail and password of your GROHE account.',
        fr: 'Saisissez l’e-mail et le mot de passe de votre compte GROHE.',
        de: 'Gib die E-Mail und das Passwort deines GROHE-Kontos ein.',
        es: 'Introduzca el correo y la contraseña de su cuenta GROHE.',
      };
    }
    return {
      en: 'GROHE refused the login: check the e-mail and password (those of the GROHE Sense app).',
      fr: 'GROHE a refusé la connexion : vérifiez l’e-mail et le mot de passe (ceux de l’application GROHE Sense).',
      de: 'GROHE hat die Anmeldung abgelehnt: Prüfe E-Mail und Passwort (die der GROHE-Sense-App).',
      es: 'GROHE ha rechazado el acceso: compruebe el correo y la contraseña (los de la app GROHE Sense).',
    };
  }
  if (err?.kind === 'network') {
    return {
      en: 'The GROHE cloud cannot be reached: check the Internet access of Gladys.',
      fr: 'Le cloud GROHE est injoignable : vérifiez l’accès Internet de Gladys.',
      de: 'Die GROHE-Cloud ist nicht erreichbar: Prüfe den Internetzugang von Gladys.',
      es: 'No se puede acceder a la nube GROHE: compruebe el acceso a Internet de Gladys.',
    };
  }
  if (err?.status === 429) {
    return {
      en: 'The GROHE cloud asks to slow down: raise the refresh interval.',
      fr: 'Le cloud GROHE demande de ralentir : augmentez l’intervalle de rafraîchissement.',
      de: 'Die GROHE-Cloud bittet um weniger Anfragen: Erhöhe das Aktualisierungsintervall.',
      es: 'La nube GROHE pide ir más despacio: aumente el intervalo de actualización.',
    };
  }
  const detail = String(err?.message ?? err ?? '').slice(0, 120);
  return {
    en: `The GROHE cloud answered with an error (${detail}). See the integration logs.`,
    fr: `Le cloud GROHE a répondu par une erreur (${detail}). Consultez les journaux de l’intégration.`,
    de: `Die GROHE-Cloud hat mit einem Fehler geantwortet (${detail}). Siehe die Protokolle der Integration.`,
    es: `La nube GROHE ha respondido con un error (${detail}). Consulte los registros de la integración.`,
  };
}

/**
 * The report of "Test the connection", after a successful read.
 *
 * @param {object[]} appliances the appliances read
 */
export function describeSuccess(appliances) {
  if (appliances.length === 0) {
    return {
      en: 'Connected to GROHE, but no Sense, Sense Guard or Blue was found on this account.',
      fr: 'Connecté à GROHE, mais aucun Sense, Sense Guard ou Blue n’a été trouvé sur ce compte.',
      de: 'Mit GROHE verbunden, aber in diesem Konto wurde kein Sense, Sense Guard oder Blue gefunden.',
      es: 'Conectado a GROHE, pero no se ha encontrado ningún Sense, Sense Guard o Blue en esta cuenta.',
    };
  }
  const list = appliances
    .slice(0, 10)
    .map((appliance) => `${appliance.name} (${TYPE_NAMES[appliance.type] ?? appliance.type})`)
    .join(', ');
  return localize((language) => {
    const count = appliances.length;
    const head = pick(language, {
      en: `Connected to GROHE: ${count} appliance${count > 1 ? 's' : ''} found`,
      fr: `Connecté à GROHE : ${count} appareil${count > 1 ? 's' : ''} trouvé${count > 1 ? 's' : ''}`,
      de: `Mit GROHE verbunden: ${count} Gerät${count > 1 ? 'e' : ''} gefunden`,
      es: `Conectado a GROHE: ${count} dispositivo${count > 1 ? 's' : ''} encontrado${count > 1 ? 's' : ''}`,
    });
    const tail = pick(language, {
      en: 'Add them from the Discover tab.',
      fr: 'Ajoutez-les depuis l’onglet Découvrir.',
      de: 'Füge sie über den Reiter Entdecken hinzu.',
      es: 'Añádalos desde la pestaña Descubrir.',
    });
    return `${head}: ${list}. ${tail}`;
  });
}
