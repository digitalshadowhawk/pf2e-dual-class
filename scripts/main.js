const MODULE_ID = "pf2e-dual-class";

const union = (a, b) => [...new Set([...a, ...b])];
const MERGE_VERSION = 2;

function buildDualClassData(class1, class2) {
    const rE = {
        "domain": "all",
        "key": "RollOption",
        "option": `class:${class2.system.slug}`,
        "priority": 0
    };

    const dClass = class1.toObject();

    dClass.name = `${class1.name} - ${class2.name}`;

    dClass.system.rules = mergeRules(class1.system.rules, class2.system.rules);
    dClass.system.rules.push(rE);

    //Attacks

    const HIGHER_OF = [
        "attacks.advanced", "attacks.martial", "attacks.simple", "attacks.unarmed",
        "classDC",
        "defenses.heavy", "defenses.light", "defenses.medium", "defenses.unarmored",
        "hp", "perception",
        "savingThrows.fortitude", "savingThrows.reflex", "savingThrows.will",
        "trainedSkills.additional"
    ];
    for (const path of HIGHER_OF) {
        const current = foundry.utils.getProperty(dClass.system, path);
        const other = foundry.utils.getProperty(class2.system, path);
        if (other > current) foundry.utils.setProperty(dClass.system, path, other);
    }
    
    if (dClass.system.attacks.martial <= dClass.system.attacks.other.rank) {
        if (class2.system.attacks.other.rank === dClass.system.attacks.other.rank) {
            let mashed = `${dClass.system.attacks.other.name}, ${class2.system.attacks.other.name}`
            mashed = mashed.replace("and ", "")
            dClass.system.attacks.other.name = [...new Set(mashed.split(','))].join(',');
        }
        if (class2.system.attacks.other.rank > dClass.system.attacks.other.rank) { dClass.system.attacks.other.name = class2.system.attacks.other.name; dClass.system.attacks.other.rank = class2.system.attacks.other.rank; }
    }
    if (dClass.system.attacks.martial >= class2.system.attacks.other.rank && dClass.system.attacks.martial >= dClass.system.attacks.other.rank) { dClass.system.attacks.other.rank = 0; dClass.system.attacks.other.name = ""; }

    // Add the 2nd class DC using rules
    dClass.system.rules.push(
        {
            key: "ChoiceSet",
            prompt: `Ability for ${class2.name} Class DC`,
            flag: `${class2.slug}Ability`,
            adjustName: false,
            choices:
                class2.system.keyAbility.value.map(a => ({ value: a, label: `PF2E.Ability${a[0].toUpperCase() + a.slice(1)}` })).
                    concat({ value: "key", label: "Character's Key Ability" })
        },
        {
            key: "ActiveEffectLike",
            mode: "override",
            path: `system.proficiencies.classDCs.${class2.slug}.attribute`,
            value: `{item|flags.pf2e.rulesSelections.${class2.slug}Ability}`,
            predicate: [{ not: { eq: [`{item|flags.pf2e.rulesSelections.${class2.slug}Ability}`, "key"] } }]
        },
        {
            key: "ActiveEffectLike",
            mode: "override",
            path: `system.proficiencies.classDCs.${class2.slug}.attribute`,
            value: "{actor|keyAttribute}",
            predicate: [{ eq: [`{item|flags.pf2e.rulesSelections.${class2.slug}Ability}`, "key"] }]
        },
        {
            key: "ActiveEffectLike",
            mode: "upgrade",
            path: `system.proficiencies.classDCs.${class2.slug}.rank`,
            value: 1
        },
        {
            key: "ActiveEffectLike",
            mode: "override",
            path: `system.proficiencies.classDCs.${class2.slug}.label`,
            value: class2.name
        },
        {
            key: "ActiveEffectLike",
            mode: "override",
            path: `system.proficiencies.classDCs.${class1.system.slug}.label`,
            value: class1.name
        }
    );

    //Description
    dClass.system.description.value = `${dClass.system.description.value} ${class2.system.description.value}`;

    //Items
    for (const [key, item] of Object.entries(class2.system.items)) {
        const existing = Object.values(dClass.system.items).find((x) => x.uuid === item.uuid);
        if (!existing) dClass.system.items[key] = item;
        else if (existing.level > item.level) existing.level = item.level;
    }

    dClass.system.keyAbility.value = union(dClass.system.keyAbility.value, class2.system.keyAbility.value);
    dClass.system.skillFeatLevels.value = union(dClass.system.skillFeatLevels.value, class2.system.skillFeatLevels.value).sort((a, b) => a - b);
    dClass.system.skillIncreaseLevels.value = union(dClass.system.skillIncreaseLevels.value, class2.system.skillIncreaseLevels.value).sort((a, b) => a - b);
    dClass.system.trainedSkills.value = union(dClass.system.trainedSkills.value, class2.system.trainedSkills.value);

    //Set the image of the Class
    dClass.img = "systems/pf2e/icons/spells/guidance.webp";

    return dClass;
}

async function createDualClassItem(class1, class2) {
    if (class1.uuid === class2.uuid) {
        ui.notifications.warn("You cannot select the same class twice");
        return null;
    }
    const data = buildDualClassData(class1, class2);
    foundry.utils.setProperty(data, `flags.${MODULE_ID}`, {
        sourceClasses: { class1: class1.uuid, class2: class2.uuid },
        mergeVersion: MERGE_VERSION
    });
    const created = await Item.create(data);
    ui.notifications.info(`Created dual class item: ${created.name}`);
    return created;
}

async function resyncDualClassItem(item) {
    const sourceClasses = item.getFlag(MODULE_ID, "sourceClasses");
    if (!sourceClasses) return ui.notifications.warn(`${item.name} has no dual-class source data.`);

    const class1 = await fromUuid(sourceClasses.class1);
    const class2 = await fromUuid(sourceClasses.class2);
    if (!class1 || !class2) return ui.notifications.error(`Could not resolve source classes for ${item.name}.`);

    const rebuilt = buildDualClassData(class1, class2);
    await item.update({ system: rebuilt.system, [`flags.${MODULE_ID}.mergeVersion`]: MERGE_VERSION });
    ui.notifications.info(`${item.name} resynced.`);
}

async function promptForTwoClasses() {
    const classesData = await getAvailableClasses();
    const sorted = [...classesData].sort((a, b) => a.name.localeCompare(b.name));
    const optionsHtml = sorted.map(c => `<option value="${c.uuid}">${c.name}</option>`).join("");

    const content = `
  <div style="display: flex; gap: 1rem;">
    <fieldset style="flex: 1;">
      <label>First Class</label>
      <select name="class1">${optionsHtml}</select>
    </fieldset>
    <fieldset style="flex: 1;">
      <label>Second Class</label>
      <select name="class2">${optionsHtml}</select>
    </fieldset>
  </div>
`;

    const result = await foundry.applications.api.DialogV2.wait({
        window: { title: "Dual Class Item Creator" },
        position: { width: 400 },
        content,
        buttons: [
            {
                action: "create",
                label: "Create",
                default: true,
                callback: (event, button) => ({
                    class1: button.form.elements.class1.value,
                    class2: button.form.elements.class2.value
                })
            },
            { action: "cancel", label: "Cancel" }
        ],
        rejectClose: false
    });

    if (!result || result === "cancel") return null;

    if (result.class1 === result.class2) {
        ui.notifications.warn("You must select two different classes.");
        return promptForTwoClasses(classesData);
    }

    const [class1, class2] = await Promise.all([fromUuid(result.class1), fromUuid(result.class2)]);
    return { class1, class2 };
}

function ruleIdentity(r) {
    switch (r.key) {
        case "MartialProficiency": return `${r.key}:${r.slug}`;
        case "ActiveEffectLike": return `${r.key}:${r.path}:${r.mode}`;
        case "RollOption": return `${r.key}:${r.domain}:${r.option}`;
        case "ChoiceSet": return `${r.key}:${r.flag}`;
        default: return null;
    }
}

function mergeRules(class1Rules, class2Rules) {
    const merged = foundry.utils.deepClone(class1Rules);

    for (const rule of class2Rules) {
        const isDuplicate = merged.some(r => foundry.utils.equals(r, rule));
        if (!isDuplicate) merged.push(rule);
    }

    const groups = new Map();
    for (const rule of merged) {
        const id = ruleIdentity(rule);
        if (!id) continue;
        if (!groups.has(id)) groups.set(id, []);
        groups.get(id).push(rule);
    }
    for (const [id, rules] of groups) {
        if (rules.length > 1) {
            console.warn(`Dual Class: conflicting rule elements for ${id}`, rules);
        }
    }

    return merged;
}

async function getAvailableClasses() {
    const classes = [
        ...game.items.contents.filter((i) => i.type === "class"),
        ...(
            await Promise.all(
                game.packs.contents
                    .filter((p) => p.metadata.type === "Item")
                    .map((p) => p.getDocuments({ type: "class" })),
            )
        ).flat(),
    ];

    return classes.filter((c) => !c.getFlag(MODULE_ID, "sourceClasses"));
}

function findStaleItems() {
    const isStale = (item) =>
        item.type === "class"
        && item.getFlag(MODULE_ID, "sourceClasses")
        && (item.getFlag(MODULE_ID, "mergeVersion") ?? 1) < MERGE_VERSION;
    return [...game.items, ...game.actors.contents.flatMap((actor) => actor.items.contents)].filter(isStale);
}

Hooks.once("init", () => {
    game.settings.register(MODULE_ID, "notifiedMergeVersion", {
        scope: "world",
        config: false,
        type: Number,
        default: 1
    });

    game.modules.get(MODULE_ID).api = {
        createDualClassItem,
        resyncDualClassItem,
        promptForTwoClasses,
        getAvailableClasses
    };
});

Hooks.once("ready", async () => {
    if (game.user !== game.users.activeGM) return;
    if (game.settings.get(MODULE_ID, "notifiedMergeVersion") >= MERGE_VERSION) return;

    const stale = findStaleItems();
    if (stale.length) {
        ui.notifications.warn(
            `Dual Class: ${stale.length} dual class item(s) were built with an older version of this module. Open each one and press Resync to update it.`,
            { permanent: true }
        );
        console.warn("Dual Class | outdated items:", stale.map((i) => (i.parent ? `${i.name} (${i.parent.name})` : i.name)));
    }
    await game.settings.set(MODULE_ID, "notifiedMergeVersion", MERGE_VERSION);
});

Hooks.on("renderItemSheetPF2e", (sheet, html) => {
    const item = sheet.document ?? sheet.object;
    if (!item?.getFlag(MODULE_ID, "sourceClasses")) return;

    const root = html[0];
    const title = root.querySelector(".window-header .window-title");
    if (!title) {
        console.warn("Dual Class: couldn't find window title to attach resync button.");
        return;
    }

    if (root.querySelector(".dual-class-resync")) return;

    const button = document.createElement("a");
    button.classList.add("dual-class-resync");
    button.innerHTML = `<i class="fa-solid fa-rotate"></i> Resync`;
    const stale = (item.getFlag(MODULE_ID, "mergeVersion") ?? 1) < MERGE_VERSION;
    if (stale) button.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> Resync (outdated)`;
    button.style.marginLeft = "0.5rem";
    button.addEventListener("click", (event) => {
        event.preventDefault();
        game.modules.get(MODULE_ID).api.resyncDualClassItem(item);
    });

    title.after(button);
});