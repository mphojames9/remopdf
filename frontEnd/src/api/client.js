import axios from 'axios';


//const API_URL = 'http://localhost:8000/api';
export const API_URL = 'https://remopdf-backend.onrender.com/api';
export const downloadBlob = (blob, filename) => {
  const reader = new FileReader();
  reader.onloadend = () => {
    let dataUrl = reader.result;
    
    // Inject the filename into the Base64 URL so Android can extract it
    dataUrl = dataUrl.replace(';base64,', `;name=${encodeURIComponent(filename)};base64,`);

    const link = document.createElement('a');
    link.href = dataUrl; 
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };
  reader.readAsDataURL(blob);
};

export const mergePdfs = async (files, onProgress) => {
  const formData = new FormData();
  files.forEach((file) => formData.append('files', file));

  const response = await axios.post(`${API_URL}/tools/merge`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    responseType: 'blob',
    onUploadProgress: (progressEvent) => {
      const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
      if (onProgress) onProgress(percentCompleted);
    }
  });

  downloadBlob(new Blob([response.data], { type: 'application/pdf' }), 'RemoPDF_Merged.pdf');
  return true;
};

export const splitPdf = async (file, onProgress) => {
  const formData = new FormData();
  formData.append('file', file);

  const response = await axios.post(`${API_URL}/tools/split`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    responseType: 'blob',
    onUploadProgress: (progressEvent) => {
      const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
      if (onProgress) onProgress(percentCompleted);
    }
  });

  downloadBlob(new Blob([response.data], { type: 'application/zip' }), 'RemoPDF_Split.zip');
  return true;
};

export const compressPdf = async (file, quality, onProgress) => {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('quality', quality);

  const response = await axios.post(`${API_URL}/tools/compress`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    responseType: 'blob',
    onUploadProgress: (progressEvent) => {
      const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
      if (onProgress) onProgress(percentCompleted);
    }
  });

  downloadBlob(new Blob([response.data], { type: 'application/pdf' }), `Compressed_${file.name}`);
  return true;
};

export const imagesToPdf = async (files, onProgress) => {
  const formData = new FormData();
  files.forEach((file) => formData.append('files', file));

  const response = await axios.post(`${API_URL}/tools/image-to-pdf`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    responseType: 'blob',
    onUploadProgress: (progressEvent) => {
      const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
      if (onProgress) onProgress(percentCompleted);
    }
  });

  downloadBlob(new Blob([response.data], { type: 'application/pdf' }), 'RemoPDF_Images.pdf');
  return true;
};

export const pdfToImages = async (files, imageType, onProgress) => {
  const formData = new FormData();
  files.forEach((file) => formData.append('files', file));
  formData.append('image_type', imageType);

  const response = await axios.post(`${API_URL}/tools/pdf-to-images`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    responseType: 'blob',
    onUploadProgress: (progressEvent) => {
      const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
      if (onProgress) onProgress(percentCompleted);
    }
  });

  downloadBlob(new Blob([response.data], { type: 'application/zip' }), 'RemoPDF_Images.zip');
  return true;
};

export const getPdfPreviews = async (files) => {
  const formData = new FormData();
  files.forEach((file) => formData.append('files', file));
  const response = await axios.post(`${API_URL}/tools/get-previews`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  });
  return response.data;
};

export const removePdfPages = async (files, config, mode, onProgress) => {
  const formData = new FormData();
  files.forEach((file) => formData.append('files', file));
  formData.append('config', JSON.stringify(config));
  formData.append('mode', mode);

  const response = await axios.post(`${API_URL}/tools/remove-pages`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    responseType: 'blob',
    onUploadProgress: (progressEvent) => {
      const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
      if (onProgress) onProgress(percentCompleted);
    }
  });

  const filename = mode === 'single' ? 'RemoPDF_Pro_Merged.pdf' : 'RemoPDF_Pro_Package.zip';
  const mimeType = mode === 'single' ? 'application/pdf' : 'application/zip';
  downloadBlob(new Blob([response.data], { type: mimeType }), filename);
  return true;
};

export const compressImages = async (files, quality, onProgress) => {
  const formData = new FormData();
  files.forEach((file) => formData.append('files', file));
  formData.append('quality', quality);

  const response = await axios.post(`${API_URL}/tools/compress-images`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    responseType: 'blob',
    onUploadProgress: (progressEvent) => {
      const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
      if (onProgress) onProgress(percentCompleted);
    }
  });

  downloadBlob(new Blob([response.data], { type: 'application/zip' }), 'RemoPDF_Premium_Compressed_Images.zip');
  return true;
};

export const pdfToWord = async (files, onProgress) => {
  const formData = new FormData();
  files.forEach((file) => formData.append('files', file));

  // One PDF: ask the server for the .docx itself. Several: a .zip of .docx files, as before.
  const single = files.length === 1;
  const response = await axios.post(`${API_URL}/tools/pdf-to-word${single ? '?single=true' : ''}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    responseType: 'blob',
    onUploadProgress: (progressEvent) => {
      const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
      if (onProgress) onProgress(percentCompleted);
    }
  });

  // Go by what actually came back, so an older server that always zips still saves correctly.
  const contentType = String(response.headers?.['content-type'] || '');
  if (single && !contentType.includes('zip')) {
    const baseName = (files[0].name || 'document').replace(/\.pdf$/i, '');
    downloadBlob(
      new Blob([response.data], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
      `${baseName}.docx`
    );
  } else {
    downloadBlob(new Blob([response.data], { type: 'application/zip' }), 'RemoPDF_Word_Files.zip');
  }
  return true;
};


export const pdfToExcel = async (files, onProgress) => {
  const formData = new FormData();
  files.forEach((file) => formData.append('files', file));

  // One PDF: ask the server for the .xlsx itself. Several: a .zip of .xlsx files, as before.
  const single = files.length === 1;
  const response = await axios.post(`${API_URL}/tools/pdf-to-excel${single ? '?single=true' : ''}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    responseType: 'blob',
    onUploadProgress: (progressEvent) => {
      const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
      if (onProgress) onProgress(percentCompleted);
    }
  });

  // Go by what actually came back, so an older server that always zips still saves correctly.
  const contentType = String(response.headers?.['content-type'] || '');
  if (single && !contentType.includes('zip')) {
    const baseName = (files[0].name || 'document').replace(/\.pdf$/i, '');
    downloadBlob(
      new Blob([response.data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      `${baseName}.xlsx`
    );
  } else {
    downloadBlob(new Blob([response.data], { type: 'application/zip' }), 'RemoPDF_Excel_Files.zip');
  }
  return true;
};

export const wordToPdf = async (files, onProgress) => {
  const formData = new FormData();
  files.forEach((file) => formData.append('files', file));

  const response = await axios.post(`${API_URL}/tools/word-to-pdf`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    responseType: 'blob',
    onUploadProgress: (progressEvent) => {
      const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
      if (onProgress) onProgress(percentCompleted);
    }
  });

  // Backend returns a single PDF when one file was sent, or a zip when converting multiple
  const contentType = response.headers['content-type'] || '';
  if (contentType.includes('zip')) {
    downloadBlob(new Blob([response.data], { type: 'application/zip' }), 'RemoPDF_Word_to_PDF.zip');
  } else {
    downloadBlob(new Blob([response.data], { type: 'application/pdf' }), 'RemoPDF_Converted.pdf');
  }
  return true;
};

export const excelToPdf = async (files, onProgress) => {
  const formData = new FormData();
  files.forEach((file) => formData.append('files', file));

  const response = await axios.post(`${API_URL}/tools/excel-to-pdf`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    responseType: 'blob',
    onUploadProgress: (progressEvent) => {
      const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
      if (onProgress) onProgress(percentCompleted);
    }
  });

  // Backend returns a single PDF when one file was sent, or a zip when converting multiple
  const contentType = response.headers['content-type'] || '';
  if (contentType.includes('zip')) {
    downloadBlob(new Blob([response.data], { type: 'application/zip' }), 'RemoPDF_Excel_to_PDF.zip');
  } else {
    downloadBlob(new Blob([response.data], { type: 'application/pdf' }), 'RemoPDF_Converted.pdf');
  }
  return true;
};

export const pptToPdf = async (files, onProgress) => {
  const formData = new FormData();
  files.forEach((file) => formData.append('files', file));

  const response = await axios.post(`${API_URL}/tools/ppt-to-pdf`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    responseType: 'blob',
    onUploadProgress: (progressEvent) => {
      const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
      if (onProgress) onProgress(percentCompleted);
    }
  });

  // Backend returns a single PDF when one file was sent, or a zip when converting multiple
  const contentType = response.headers['content-type'] || '';
  if (contentType.includes('zip')) {
    downloadBlob(new Blob([response.data], { type: 'application/zip' }), 'RemoPDF_PowerPoint_to_PDF.zip');
  } else {
    downloadBlob(new Blob([response.data], { type: 'application/pdf' }), 'RemoPDF_Converted.pdf');
  }
  return true;
};

// Converts ONE Word, Excel or PowerPoint file to PDF and hands the PDF back as a File
// (nothing is downloaded), so the editor can open it straight away.
const OFFICE_TO_PDF_ENDPOINT = { word: 'word-to-pdf', excel: 'excel-to-pdf', ppt: 'ppt-to-pdf' };

export const convertOfficeToPdf = async (kind, file, onProgress) => {
  const endpoint = OFFICE_TO_PDF_ENDPOINT[kind];
  if (!endpoint) throw new Error(`Unsupported conversion: ${kind}`);

  const formData = new FormData();
  formData.append('files', file);

  const response = await axios.post(`${API_URL}/tools/${endpoint}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    responseType: 'blob',
    onUploadProgress: (progressEvent) => {
      const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
      if (onProgress) onProgress(percentCompleted);
    }
  });

  // Make sure what came back really is a PDF before the editor tries to open it.
  const head = new Uint8Array(await response.data.slice(0, 5).arrayBuffer());
  const isPdf = head.length === 5 && String.fromCharCode(...head) === '%PDF-';
  if (!isPdf) throw new Error('The server did not return a PDF.');

  const baseName = (file.name || 'document').replace(/\.[^.]+$/, '');
  return new File([response.data], `${baseName}.pdf`, { type: 'application/pdf' });
};

export const addPasswordToPdf = async (file, password, onProgress) => {
  const formData = new FormData();
  formData.append('file', file); // Single file injection
  formData.append('password', password);

  const response = await axios.post(`${API_URL}/tools/add-password`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    responseType: 'blob',
    onUploadProgress: (progressEvent) => {
      const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
      if (onProgress) onProgress(percentCompleted);
    }
  });

  const baseName = file.name.rsplit ? file.name.rsplit('.', 1)[0] : file.name.split('.').slice(0, -1).join('.');
  downloadBlob(new Blob([response.data], { type: 'application/pdf' }), `${baseName || 'RemoPDF'}_protected.pdf`);
  return true;
};

export const verifyPdfPassword = async (file, password) => {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('password', password);

  const response = await axios.post(`${API_URL}/tools/verify-password`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  });
  return response.data;
};

export const removePdfPassword = async (file, password, onProgress) => {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('password', password);

  const response = await axios.post(`${API_URL}/tools/remove-password`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    responseType: 'blob',
    onUploadProgress: (progressEvent) => {
      const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
      if (onProgress) onProgress(percentCompleted);
    }
  });

  const baseName = file.name.rsplit ? file.name.rsplit('.', 1)[0] : file.name.split('.').slice(0, -1).join('.');
  downloadBlob(new Blob([response.data], { type: 'application/pdf' }), `${baseName || 'RemoPDF'}_unlocked.pdf`);
  return true;
};

export const changePdfPassword = async (file, oldPassword, newPassword, onProgress) => {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('old_password', oldPassword);
  formData.append('new_password', newPassword);

  const response = await axios.post(`${API_URL}/tools/change-password`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    responseType: 'blob',
    onUploadProgress: (progressEvent) => {
      const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
      if (onProgress) onProgress(percentCompleted);
    }
  });

  const baseName = file.name.rsplit ? file.name.rsplit('.', 1)[0] : file.name.split('.').slice(0, -1).join('.');
  downloadBlob(new Blob([response.data], { type: 'application/pdf' }), `${baseName || 'RemoPDF'}_updated.pdf`);
  return true;
};

export const pdfToPpt = async (files, onProgress) => {
  const formData = new FormData();
  files.forEach((file) => formData.append('files', file));

  // One PDF: ask the server for the .pptx itself. Several: a .zip of .pptx files, as before.
  const single = files.length === 1;
  try {
    const response = await axios.post(`${API_URL}/tools/pdf-to-ppt${single ? '?single=true' : ''}`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      responseType: 'blob',
      onUploadProgress: (progressEvent) => {
        const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
        if (onProgress) onProgress(percentCompleted);
      }
    });

    // Go by what actually came back, so an older server that always zips still saves correctly.
    const contentType = String(response.headers?.['content-type'] || '');
    if (single && !contentType.includes('zip')) {
      const baseName = (files[0].name || 'document').replace(/\.pdf$/i, '');
      downloadBlob(
        new Blob([response.data], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }),
        `${baseName}_Presentation.pptx`
      );
    } else {
      downloadBlob(new Blob([response.data], { type: 'application/zip' }), 'RemoPDF_PowerPoint_Files.zip');
    }
    return true;
  } catch (error) {
    // CRITICAL FIX: If the server rejects the file with a JSON error (like a 403 ENCRYPTED flag), 
    // Axios hides it inside the Blob format. We must extract the text back into JSON to read it.
    if (error.response && error.response.data && error.response.data instanceof Blob) {
      const text = await error.response.data.text();
      try {
        const json = JSON.parse(text);
        throw json; // Throw the parsed JSON to the frontend
      } catch (e) {
        throw error;
      }
    }
    throw error;
  }
};

export const processEditedPdf = async (file, editsJson, onProgress) => {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('edits_json', JSON.stringify(editsJson));

  const response = await axios.post(`${API_URL}/process-pdf`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    responseType: 'blob',
    onUploadProgress: (progressEvent) => {
      const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
      if (onProgress) onProgress(percentCompleted);
    }
  });

  const baseName = file.name.rsplit ? file.name.rsplit('.', 1)[0] : file.name.split('.').slice(0, -1).join('.');
  downloadBlob(new Blob([response.data], { type: 'application/pdf' }), `${baseName}_edited.pdf`);
  return true;
};

export const scanQrCode = async (file) => {
  const formData = new FormData();
  formData.append('file', file);

  const response = await axios.post(`${API_URL}/tools/scan-qr`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  });
  
  return response.data;
};

export const extractZipArchive = async (file, password, mode, onProgress) => {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('password', password);
  formData.append('mode', mode);

  // Replaced '/api/extract-zip' with the global API_URL
  const response = await axios.post(`${API_URL}/tools/extract-zip`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress: (progressEvent) => {
      if (progressEvent.total) {
        const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
        onProgress(percent);
      }
    },
    responseType: 'blob'
  });

  return response.data;
};
