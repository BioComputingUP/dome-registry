# *Get started with the* *[DOME Registry](registry.dome-ml.org)*

Our repository is devided into 3 parts:
- dome-registry-core (shared logic between frontend and backend)
- dome-registry-ui (backend)
- dome-registry-ws (frontend) 



## *Installation*

Clone the github [Repository](https://github.com/BioComputingUP/dome-registry/)


```sh
git clone git@github.com:BioComputingUP/dome-registry.git
cd dome-registry
```

## 1. Install dependencies for dome-registry-core

```sh
cd dome-registry-core/
nvm use
npm install
# Create a symlink in the global node_modules
npm link
cd ..
```
## 2. Install dependencies for dome-registry-ui

```sh
cd dome-registry-ui/
nvm use
npm install
#Link the core repo for the connection between the frontend and the backend
npm link dome-registry-core
cd ..
```
### Build UI (to be served by Apache or nginx)
```sh
npm run build-dev
# This command will produce a 'dist' folder with index.html and associated files. Point the Apache virtual host or nginx server block to the 'dist' folder to serve it properly in a production environment
```
## 3. Install dependencies for dome-registry-ws

```bash
cd dome-registry-ws/
nvm use
npm install
# Link the core repo for the connection between the frontend and the backend
npm link dome-registry-core
cd ..
```


## launching the frontend and the backend 
### frontend
```sh
cd dome-registry-ui
nvm use
npm run start-dev
# open http://localhost:4200/
```
### Backend
```sh
cd dome-registry-ws
nvm use
npm run start:dev
```


## Deposition tokens

A deposition token lets a program, such as DOME Copilot, save entries for a person. The person signs in with ORCID, opens **Deposition tokens** in the menu under their name, and makes a token. It lasts 7, 30, 60 or 90 days, starts with `dome_`, and is shown only once. A person can have 5 tokens at a time and can cancel any of them, which stops it at once.

A token can only add private entries for its owner. It cannot change, publish or delete anything, and it cannot manage tokens. Only a SHA-256 hash of each token is stored, in the `deposittokens` collection.

Check a token, then save an entry with it:

```
curl -H "Authorization: Bearer dome_..." https://registry.dome-ml.org/api/deposit

curl -X POST https://registry.dome-ml.org/api/deposit \
  -H "Authorization: Bearer dome_..." -H "Content-Type: application/json" \
  -d '{"publication": {"title": "A paper", "doi": "10.1000/xyz"}, "dataset": {"provenance": "..."}}'
```

The body has the sections `publication`, `dataset`, `optimization`, `model` and `evaluation` with the same fields as an entry. Every field is text, except `publication.tags`, which is a list. Other fields are ignored. The reply gives the `shortid` of the new entry, which opens at `/review/<shortid>`. The entry is private and marked as made with AI, like entries saved from the Copilot page. A person can save 30 entries an hour with tokens.

The code is in `dome-registry-ws/src/deposit-token/` and `dome-registry-ui/src/app/deposit-tokens/`. Its tests need a throwaway MongoDB:

```
DEPOSIT_TEST_MONGO=mongodb://127.0.0.1:27017/deposit_test npx jest src/deposit-token
```

## Styling System

The DOME Registry uses a comprehensive SCSS-based styling system located in `dome-registry-ui/src/styles/`. This system includes variables, mixins, and component-specific styles to maintain a consistent look and feel across the application. For more information on how to use the styling system, please refer to the [styles README](dome-registry-ui/src/styles/README.md).

## License

[MIT](https://choosealicense.com/licenses/mit/)
