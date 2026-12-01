import { faTrashCan } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { Alert, Button, Group, Modal, Stack, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { httpErrorToHuman } from '@/api/axios.ts';
import TitleCard from '@/elements/data-display/TitleCard.tsx';
import { useToast } from '@/providers/ToastProvider.tsx';
import { useServerStore } from '@/stores/server.ts';
import { deleteOwnedServer } from './api.ts';
import translations from './translations.ts';

export default function DeleteServerContainer() {
  const { t } = translations.useTranslations();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const server = useServerStore((state) => state.server);
  const [opened, setOpened] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const [deleting, setDeleting] = useState(false);

  if (!server.isOwner) return null;

  const closeModal = () => {
    if (deleting) return;
    setOpened(false);
    setConfirmName('');
  };

  const doDelete = async () => {
    if (confirmName !== server.name) return;

    setDeleting(true);
    try {
      await deleteOwnedServer(server.uuid, confirmName);
      addToast(t('delete.started', {}), 'success');
      setOpened(false);
      navigate('/');
    } catch (reason) {
      addToast(httpErrorToHuman(reason), 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <TitleCard
      title={t('delete.title', {})}
      icon={<FontAwesomeIcon icon={faTrashCan} />}
      className='h-full order-60'
    >
      <Modal
        opened={opened}
        onClose={closeModal}
        title={t('delete.modalTitle', {})}
        closeOnClickOutside={!deleting}
        closeOnEscape={!deleting}
        withCloseButton={!deleting}
      >
        <Stack>
          <Alert color='red'>{t('delete.warning', { name: server.name }).md()}</Alert>
          <TextInput
            required
            label={t('delete.confirmName', {})}
            placeholder={t('delete.confirmPlaceholder', {})}
            value={confirmName}
            onChange={(event) => setConfirmName(event.currentTarget.value)}
            disabled={deleting}
          />
          <Group justify='flex-end'>
            <Button variant='default' onClick={closeModal} disabled={deleting}>
              {t('delete.cancel', {})}
            </Button>
            <Button color='red' onClick={doDelete} loading={deleting} disabled={confirmName !== server.name}>
              {t('delete.button', {})}
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Stack h='100%'>
        <Text>{t('delete.description', {})}</Text>
        <Group mt='auto'>
          <Button color='red' onClick={() => setOpened(true)}>
            {t('delete.button', {})}
          </Button>
        </Group>
      </Stack>
    </TitleCard>
  );
}
