import { useEffect, useState } from 'react';
import { Field, Input } from '@/components/ui';
import { t } from '@/lib/i18n';
import {
  DEFAULT_IMAGE_MODEL,
  IMAGE_MODEL_KEY,
  ImageModelSchema,
} from '@/lib/messaging/ai-image-messages';
import type { StorageAreaLike } from '@/lib/platform';

/** Image model used by the AI image generator (chrome.storage.sync; a model id is not a secret). */
export function ImageModelSetting({ area }: { area: StorageAreaLike }) {
  const [model, setModel] = useState(DEFAULT_IMAGE_MODEL);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void area.get(IMAGE_MODEL_KEY).then(
      (items) => {
        const parsed = ImageModelSchema.safeParse(items[IMAGE_MODEL_KEY]);
        if (!cancelled && parsed.success) setModel(parsed.data);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [area]);

  const valid = ImageModelSchema.safeParse(model.trim()).success;

  function save() {
    const value = model.trim();
    if (!ImageModelSchema.safeParse(value).success) return;
    const write =
      value === DEFAULT_IMAGE_MODEL
        ? area.remove(IMAGE_MODEL_KEY)
        : area.set({ [IMAGE_MODEL_KEY]: value });
    void write.then(() => {
      setModel(value);
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Field
        label={
          <>
            {t('aiImage.model')}{' '}
            <span role="status" className="ml-1 font-semibold text-ok">
              {saved ? t('options.saved') : ''}
            </span>
          </>
        }
        hint={t('aiImage.modelHelp', { model: DEFAULT_IMAGE_MODEL })}
        htmlFor="imageModel"
      >
        <Input
          name="imageModel"
          mono
          maxLength={100}
          spellCheck={false}
          aria-invalid={!valid}
          value={model}
          onChange={(e) => setModel(e.target.value)}
          onBlur={save}
        />
      </Field>
    </form>
  );
}
