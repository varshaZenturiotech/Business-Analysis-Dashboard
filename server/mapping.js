export const suggestMapping = async (ds) => {
  const collections = await ds.listCollections().toArray();

  const suggestions = {
    signupCollection: null,
    signupUserField: null,
    activityCollections: [],
    activityUserField: null
  };

  for (const c of collections) {
    const colName = c.name;
    const col = ds.collection(colName);
    const sample = await col.aggregate([{ $sample: { size: 10 } }]).toArray();

    let isSignup = false;
    let isActivity = false;
    let userField = null;

    if (/user|member|account|customer/i.test(colName)) isSignup = true;
    if (/event|log|activity|session/i.test(colName)) isActivity = true;

    for (const doc of sample) {
      for (const key of Object.keys(doc)) {
        if (/userId|user_id|ssId|customerId/i.test(key)) {
          userField = key;
        }
      }
    }

    if (isSignup && !suggestions.signupCollection) {
      suggestions.signupCollection = colName;
      suggestions.signupUserField = userField || '_id';
    } else if (isActivity || (!isSignup && userField)) {
      suggestions.activityCollections.push(colName);
      if (!suggestions.activityUserField && userField) {
        suggestions.activityUserField = userField;
      }
    }
  }

  return suggestions;
};
