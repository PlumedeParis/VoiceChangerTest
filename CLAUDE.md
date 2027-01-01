# villager-talker

The page shows its version at the top right. Raise it with every change users can notice, in both
`index.html` (`#version`) and `package.json`; a test checks that they match.
Also raise the `?v=` after `style.css` and `js/app.js` in `index.html`, so browsers do not mix old and new files.
New feature or noticeably different sound: 1.2.0 -> 1.3.0. Fix or small tweak: 1.2.0 -> 1.2.1.
