import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';

const root=fileURLToPath(new URL('..',import.meta.url));
const contract=JSON.parse(await readFile(join(root,'assets/public-contract.json'),'utf8'));
const q=value=>JSON.stringify(value);
const list=value=>value.map(q).join(',');
  static const translationLanguageNames = <String, String>{${contract.languages.map(item=>q(item.translationId)+": "+q(item.name)).join(",")}};\n  static const officialBase = ${q(contract.officialRepositories.base)};\n  static const officialChannels = <String>[${list(contract.officialRepositories.channels)}];\n  static const sourcesRepository = '\$officialBase/sources/index.json';\n  static const reverseSearchRepository = '\$officialBase/reverse-search/index.json';\n  static const metadataRepository = '\$officialBase/metadata/index.json';\n  static const tagTranslationsChannel = ${q(contract.officialRepositories.tagTranslations)};\n}\n`;
const ts=`/** Generated from ../../../assets/public-contract.json. Do not edit values here. */\nexport const sourceProtocol = ${JSON.stringify(contract.sourceProtocol)} as const;\nexport const domainOrder: readonly string[] = ${JSON.stringify(contract.domains.order)};\nexport const domainDimension = ${JSON.stringify(contract.domains.dimension)} as const;\nexport const domainMedia = ${JSON.stringify(contract.domains.media)} as const;\nexport const languages = ${JSON.stringify(Object.fromEntries(contract.languages.map(item=>[item.id,{name:item.name,translationId:item.translationId}])))} as const;\nexport const officialRepositories = ${JSON.stringify(contract.officialRepositories)} as const;\nexport type PublicLanguage = keyof typeof languages;\nexport type PublicMediaKind = typeof sourceProtocol.mediaKinds[number];\nexport type PublicCategory = typeof sourceProtocol.categories[number];\n`;
await writeFile(join(root,'clients/web/packages/domain-model/src/public-contract.ts'),ts,'utf8');
await writeFile(join(root,'clients/web/packages/source-contract/src/public-contract.ts'),`/** Generated from ../../../assets/public-contract.json. */\nexport const sourceContract = ${JSON.stringify(contract.sourceProtocol)} as const;\n`,'utf8');
