# RAPT Pill

Fait entrer vos densimètres flottants **RAPT Pill** (KegLand) dans Gladys : densité, densité initiale, alcool estimé, atténuation apparente, température, batterie, signal et âge du dernier relevé, lus par l'API cloud officielle de RAPT. Des déclencheurs de scène vous préviennent quand la fermentation est finie (densité stable), quand le fermenteur est trop froid ou trop chaud, et quand une Pill a besoin d'une pile neuve. Un widget de tableau de bord montre où en est chaque brassin.

> **Développée sans le matériel : vos retours sont les bienvenus.** Cette intégration a été écrite d'après la description Swagger officielle de l'API RAPT et les unités des clients de la communauté, sans Pill ni compte RAPT. Si quelque chose vous semble faux, ouvrez un ticket : https://github.com/guim31/gladys-rapt-pill/issues

Cette intégration n'est pas affiliée à KegLand. RAPT et RAPT Pill sont des marques de KegLand.

## Prérequis

- Gladys Assistant **5.1.0** ou plus récent, avec un accès Internet : les valeurs viennent du cloud RAPT, pas directement de la Pill.
- Une ou plusieurs RAPT Pill enregistrées dans l'application RAPT (https://app.rapt.io), qui envoient en Wi-Fi ou par un pont Bluetooth RAPT (Fermentation Chamber, Temperature Controller, BrewZilla…).
- Un **secret d'API** de votre compte RAPT. KegLand fournit l'API sans support, et peut la changer sans préavis.

## Configuration

1. Dans l'application RAPT, ouvrez **Mon compte → API Secrets** et créez un secret. Copiez-le tout de suite : il ne s'affiche qu'une fois.
2. Dans Gladys, ouvrez **Intégrations**, installez **RAPT Pill** (Intégrations → Installer depuis GitHub, adresse `https://github.com/guim31/gladys-rapt-pill`, ou depuis le store), puis remplissez sa configuration :
   - **E-mail du compte RAPT** et **Secret d'API** (le secret, pas votre mot de passe) ;
   - **Unité de densité** : SG (1,050), degrés Plato ou degrés Brix. À choisir avant d'ajouter les Pills : changer d'unité ensuite crée de nouvelles fonctionnalités de densité, nommées avec l'unité, et Gladys propose « Mettre à jour » ;
   - **Unité de température** : °C ou °F, pour la fonctionnalité de température, le widget et la plage ci-dessous ;
   - **Intervalle de rafraîchissement** : de 5 à 60 minutes (15 par défaut, l'intervalle d'envoi par défaut d'une Pill) ;
   - **Température de fermentation minimale / maximale** : la plage du déclencheur « Température hors plage », dans l'unité ci-dessus ;
   - **Seuil de batterie faible** : 10, 20 ou 30 % ;
   - **Langue des noms de fonctionnalités** : français par défaut.
3. Appuyez sur **Tester la connexion** : le message liste les Pills trouvées et les requêtes d'API de l'heure.
4. Ouvrez l'onglet **Découverte** de l'intégration et ajoutez les Pills à Gladys.

## Appareils et fonctionnalités

Un appareil Gladys par Pill du compte, nommé comme dans l'application RAPT :

| Fonctionnalité (noms français) | Unité         | Ce que c'est                                                                                        |
| ------------------------------ | ------------- | --------------------------------------------------------------------------------------------------- |
| Densité                        | SG, °P ou °Bx | la dernière densité envoyée par la Pill                                                             |
| Densité initiale               | SG, °P ou °Bx | celle de la session de profil RAPT en cours, sinon la densité la plus haute du brassin (ci-dessous) |
| Alcool estimé                  | %             | (DI − D) × 131,25                                                                                   |
| Atténuation apparente          | %             | (DI − D) / (DI − 1)                                                                                 |
| Température                    | °C ou °F      | la température du liquide                                                                           |
| Batterie                       | %             |                                                                                                     |
| Signal (dBm)                   | dBm           | signal Wi-Fi ou Bluetooth de la Pill                                                                |
| Âge du dernier relevé          | minutes       | une Pill qui n'envoie plus (pile vide, hors de portée) montre un âge qui grandit                    |

Sans session de profil dans l'application RAPT, l'intégration apprend elle-même la densité initiale : la densité la plus haute du brassin, un nouveau brassin commençant quand la densité remonte de 0,010 ou plus (la Pill a changé de moût). La première fois qu'elle voit une Pill, elle lit ses quatre derniers jours de télémétrie.

Une Pill muette depuis plus de six heures apparaît injoignable, et ses valeurs ne sont plus publiées.

## Widget

Le widget **Fermentation** montre, pour une Pill, la densité, l'alcool estimé, l'atténuation apparente et la température, la courbe de densité de la semaine (une fois la Pill ajoutée à Gladys), et les détails : densité initiale, « Stable depuis 30 h » quand la densité ne bouge plus, batterie, signal, dernier relevé. Sans Pill choisie, il montre une ligne par Pill. La courbe et les détails se masquent dans les réglages du widget.

## Déclencheurs et actions

Trois déclencheurs de scène, chacun une fois par événement :

- **Densité stable (fin de fermentation)** : la densité d'un brassin en fermentation ne bouge plus (à ±0,001 près) depuis 12, 24, 48 ou 72 heures. La durée se choisit dans le déclencheur ; la densité, l'alcool et l'atténuation sont des variables de la scène. Une Pill posée dans l'eau ne le déclenche jamais : la densité doit avoir baissé d'au moins 0,005. Un palier déjà atteint quand la Pill est ajoutée à Gladys n'est pas annoncé : seules les durées suivantes le sont.
- **Température hors plage** : la température est sortie de la plage de la configuration, trop froid ou trop chaud (filtre sur le sens). Il ne se redéclenche qu'après un retour de 0,5° à l'intérieur de la plage.
- **Batterie faible** : la batterie est descendue au seuil de la configuration ; il se redéclenche après une batterie remontée de 10 points au-dessus.

Une action de scène, **Lire la fermentation** : elle donne la dernière densité, la densité initiale, l'alcool, l'atténuation, la température, la batterie et les heures de densité stable d'une Pill aux actions suivantes de la scène (pour composer un message, par exemple). Elle échoue quand la Pill n'a pas de relevé récent.

## Exemples de scènes

- « Densité stable (fin de fermentation) » depuis 48 heures → envoyer un message « Pale ale : {{gravity}}, {{abv}} %, prête à embouteiller ».
- « Température hors plage », trop chaud → allumer le ventilateur de la pièce de fermentation, et envoyer un message.
- Chaque matin à 8 h → **Lire la fermentation** → envoyer un message avec la densité et les heures de densité stable.

## Rafraîchissement et quota d'API

L'intégration lit le cloud RAPT avec son propre minuteur : une requête par relève pour toutes les Pills du compte, plus un jeton toutes les 55 minutes (le wiki RAPT demande de réutiliser les jetons jusqu'à leur expiration) et, une fois par nouvelle Pill, ses quatre derniers jours de télémétrie. À 15 minutes, cela fait environ cinq requêtes par heure. KegLand ne publie pas de quota mais suit les requêtes d'API et peut retirer un accès abusif : l'intégration n'envoie jamais plus de 60 requêtes par heure, et attend le temps demandé après un HTTP 429. Lire plus vite que la Pill n'envoie n'apporte rien.

La Pill peut aussi envoyer ses relevés en local, en MQTT ou par webhook (réglages de la Pill dans l'application RAPT). Cette intégration ne s'en sert pas ; l'intégration MQTT de Gladys peut les recevoir.

## Dépannage

- « e-mail ou secret d'API refusé » : vérifiez l'e-mail du compte, et créez un nouveau secret (un secret d'API ne peut pas être réaffiché).
- « trop de requêtes au cloud RAPT » : la relève reprend toute seule ; allongez l'intervalle si un autre outil lit le même compte.
- Aucune Pill : vérifiez que la Pill est enregistrée dans l'application RAPT avec le même compte.
- Pour voir le détail, mettez `LOG_LEVEL=debug` dans les réglages de l'intégration : les logs n'affichent jamais le secret ni le jeton.

## Limites

- Les valeurs viennent du cloud : pas de relevé sans Internet, et seulement au rythme d'envoi de la Pill.
- Les unités de l'API ne sont pas documentées : l'intégration lit la densité en points (1012,4 pour 1,0124), comme les clients de la communauté, et accepte SG ou Plato ; la température en °C.
- L'alcool et l'atténuation sont des estimations ; la densité initiale apprise des relevés ignore ce qui s'est passé avant que la Pill soit dans le moût.
- Les autres appareils RAPT (BrewZilla, Fermentation Chamber, Temperature Controller…) ne sont pas gérés.
