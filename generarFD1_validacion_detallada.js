// generarFD1.js

const fs = require('fs');
const path = require('path');

const { create } =
  require('xmlbuilder2');

const validator =
  require('xsd-schema-validator');

const {
  postgresPool
} = require('../util/condb');

// ======================================================
// BUILDERS
// ======================================================

const {

  crearRootFD1

} = require('./builders/root');

const {

  agregarSujetoObligado

} = require('./builders/sujetoObligado');

const {

  crearOperacion

} = require('./builders/operacion');

const {

  agregarLiquidacion

} = require('./builders/liquidacion');

const {

  agregarSucursal

} = require('./builders/sucursal');

const {

  agregarPersonaFisica

} = require('./builders/personaFisica');

const {

  agregarDomicilio

} = require('./builders/domicilio');

// ======================================================
// HELPERS
// ======================================================

const {

  limpiarTexto

} = require('./helpers/fd1Helper');

const {

  validarRegistroFD1

} = require('./helpers/preValidarFD1');

// ======================================================
// DIAGNÓSTICO DE VALIDACIONES
// ======================================================

function normalizarErroresValidacion(validacion) {

  const errores =
    validacion?.errores;

  if (

    Array.isArray(errores)

  ) {

    return errores;

  }

  if (

    errores

  ) {

    return [errores];

  }

  return [
    'El registro fue marcado como inválido, pero el validador no indicó la causa.'
  ];

}

function crearDiagnosticoRegistro(

  item,

  validacion,

  indice

) {

  return {

    indice:
      indice + 1,

    folio:
      item.operacion
        ?.folio ||
      item.operacion
        ?.idmovimiento ||
      'N/A',

    valido:
      validacion?.valido === true,

    errores:
      normalizarErroresValidacion(
        validacion
      ),

    // Permite identificar el valor exacto que llegó
    // vacío, inválido o fuera del catálogo.
    registro: {

      operacion:
        item.operacion || null,

      cliente:
        item.cliente || null,

      perfil_transaccional:
        item.perfil_transaccional || null

    }

  };

}

function detectarCamposConFallback(

  item,

  indice

) {

  const advertencias =
    [];

  const agregarAdvertencia = (

    campo,

    valorUsado,

    motivo

  ) => {

    advertencias.push({

      indice:
        indice + 1,

      folio:
        item.operacion
          ?.folio ||
        item.operacion
          ?.idmovimiento ||
        'N/A',

      campo,

      valorRecibido:
        null,

      valorUsado,

      motivo

    });

  };

  if (

    item.operacion
      ?.monto_mn === null ||
    item.operacion
      ?.monto_mn === undefined ||
    item.operacion
      ?.monto_mn === ''

  ) {

    agregarAdvertencia(
      'operacion.monto_mn',
      0,
      'El generador sustituye un monto ausente por 0.'
    );

  }

  if (

    !item.operacion
      ?.instrumento
      ?.clave

  ) {

    agregarAdvertencia(
      'operacion.instrumento.clave',
      '01',
      'La consulta SQL no entrega este campo y el generador usa 01.'
    );

  }

  if (

    !item.operacion
      ?.cp_sucursal

  ) {

    agregarAdvertencia(
      'operacion.cp_sucursal',
      item.cliente?.cp || '99999',
      'La consulta SQL no entrega este campo; se usa el CP del cliente o 99999.'
    );

  }

  if (

    !item.operacion
      ?.folio

  ) {

    agregarAdvertencia(
      'operacion.folio',
      item.operacion
        ?.idmovimiento ||
      'N/A',
      'La consulta SQL no entrega folio; el diagnóstico usa idmovimiento o N/A.'
    );

  }

  return advertencias;

}

function validarParametrosReporte(params) {

  const errores =
    [];

  const anio =
    Number(params?.anio);

  const trimestre =
    Number(params?.p_trimestre);

  const claveOrgano =
    String(
      params?.p_clave_organo || ''
    ).trim();

  const claveSujeto =
    String(
      params?.p_clave_sujeto || ''
    ).trim();

  if (

    !Number.isInteger(anio) ||
    anio < 2000 ||
    anio > 2100

  ) {

    errores.push(
      'anio debe ser un número entero entre 2000 y 2100.'
    );

  }

  if (

    ![1, 2, 3, 4]
      .includes(trimestre)

  ) {

    errores.push(
      'p_trimestre debe ser 1, 2, 3 o 4.'
    );

  }

  if (

    !claveOrgano

  ) {

    errores.push(
      'p_clave_organo es obligatorio.'
    );

  }

  if (

    !claveSujeto

  ) {

    errores.push(
      'p_clave_sujeto es obligatorio.'
    );

  }

  if (

    errores.length > 0

  ) {

    const error =
      new Error(
        `Parámetros FD1 inválidos: ${errores.join(' ')}`
      );

    error.detalle =
      errores;

    throw error;

  }

  return {

    anio,

    trimestre,

    claveOrgano,

    claveSujeto

  };

}

// ======================================================
// GENERAR FD1
// ======================================================

async function generarReporteFD1_(

  params,

  formato = 'descargar'

) {

  const parametros =
    validarParametrosReporte(
      params
    );

  const client =
    await postgresPool.connect();

  try {


    console.log(
      '===================================='
    );

    console.log(
      'GENERANDO FD1'
    );

    console.log(
      '===================================='
    );

    // ==================================================
    // CONSULTA SQL
    // ==================================================

    const query = `

  SELECT reporte_fd1_trimestral(

    jsonb_build_object(

      'anio', $1:: integer,

      'trimestre', $2:: integer

    )

  ) AS reporte

`;

    const result =
      await client.query(

        query,

        [
          parametros.anio,
          parametros.trimestre
        ]

      );

      console.log(
        'RESULTADO SQL:',
        result.rows[0]
      );
    const reporte =
      result.rows[0]?.reporte;

    if (!reporte) {

      throw new Error(
        'No se obtuvo reporte'
      );

    }

    if (

      reporte.action === 'error'

    ) {

      throw new Error(
        reporte.message ||
        'La función reporte_fd1_trimestral devolvió un error.'
      );

    }

    // ==================================================
    // DATA
    // ==================================================

    const data =
      reporte.data || [];

    if (

      !Array.isArray(data)

    ) {

      throw new Error(
        'La propiedad reporte.data no contiene un arreglo de operaciones.'
      );

    }

    console.log(
      'OPERACIONES:',
      data.length
    );

    // ==================================================
    // VALIDAR
    // ==================================================

    const registrosValidos =
      [];

    const errores =
      [];

    const camposNoValidados =
      [];

    for (

      const [indice, item]
        of data.entries()

    ) {

      const validacion =
        validarRegistroFD1(
          item
        );

      const advertencias =
        detectarCamposConFallback(
          item,
          indice
        );

      camposNoValidados.push(
        ...advertencias
      );

      item.validacion_fd1 =
        {
          ...(validacion || {}),
          advertencias
        };

        console.log(
          'Validando operación:',
          item.operacion
            ?.folio ||
          item.operacion
            ?.idmovimiento ||
          'N/A',
          'Valido:',
          validacion?.valido === true
        );

      if (

        validacion?.valido === true

      ) {

        registrosValidos
          .push(item);

      } else {

        const diagnostico =
          crearDiagnosticoRegistro(

            item,

            validacion,

            indice

          );

        errores.push(
          diagnostico
        );

        console.warn(
          '❌ REGISTRO FD1 NO VÁLIDO:',
          JSON.stringify(
            diagnostico,
            null,
            2
          )
        );

      }

    }

    console.log(
      'VALIDOS:',
      registrosValidos.length
    );

    console.log(
      'INVALIDOS:',
      errores.length
    );

    if (

      errores.length > 0

    ) {

      console.warn(
        '⚠️ CAMPOS/REGISTROS QUE NO PASARON LA VALIDACIÓN:'
      );

      console.dir(
        errores,
        {
          depth: null
        }
      );

    }

    if (

      camposNoValidados.length > 0

    ) {

      console.warn(
        '⚠️ CAMPOS COMPLETADOS CON VALORES ALTERNATIVOS SIN VALIDACIÓN EXPLÍCITA:'
      );

      console.table(
        camposNoValidados
      );

    }

    // ==================================================
    // ROOT XML
    // ==================================================

    const root =
      crearRootFD1();

    // ==================================================
    // TRIMESTRE
    // ==================================================

    root
      .ele(
        'trimestre_reportado'
      )
      .txt(
        `${parametros.anio}-${parametros.trimestre}`
      )
      .up();

    // ==================================================
    // SUJETO OBLIGADO
    // ==================================================

    agregarSujetoObligado(

      root,

      {

        claveOrgano:


          parametros.claveOrgano
        ,

        claveSujeto:


          parametros.claveSujeto


      }

    );

    // ==================================================
    // OPERACIONES
    // ==================================================

    const operacionesXML =
      root.ele(
        'operaciones'
      );

    // ==================================================
    // SIN OPERACIONES
    // ==================================================




    // ==================================================
    // RECORRER
    // ==================================================

    let consecutivoFD1 = 1;

    for (

      const item of registrosValidos

    ) {

      console.log(
        'Procesando operación:',
        item
      );
      // ================================================
      // CREAR OPERACION
      // ================================================

      console.log(
        'Creando operación:',item.operacion
      );

      const op =
        crearOperacion(

          operacionesXML,

          item,

          parametros.anio,
          
          consecutivoFD1
        );

        consecutivoFD1++;
      // ================================================
      // LIQUIDACION
      // ================================================

      agregarLiquidacion(

        op,

        {

          monto:

            Number(

              item.operacion
                ?.monto_mn || 0

            ).toFixed(2),

          instrumento:

            item.operacion
              ?.instrumento
              ?.clave ||

            '01'

        }

      );

      // ================================================
      // SUCURSAL
      // ================================================

      agregarSucursal(

        op,

        item.operacion
          ?.cp_sucursal ||

        item.cliente
          ?.cp ||

        '99999'

      );

      // ================================================
      // PERSONA REPORTADA
      // ================================================

      const personaReportada =

        op.ele(
          'persona_reportada'
        );

      // ================================================
      // PERSONA
      // ================================================

      const persona =

        personaReportada
          .ele('persona')
          .ele('usuario')
          .ele('tipo_persona');

      // ================================================
      // PERSONA FISICA
      // ================================================

      agregarPersonaFisica(

        persona,

        item.cliente

      );

      // ================================================
      // DOMICILIO
      // ================================================

      agregarDomicilio(

        personaReportada,

        item.cliente

      );

    }

    operacionesXML.up();

    // ==================================================
    // XML FINAL
    // ==================================================

    const xml =
      root.end({

        prettyPrint: true

      });

    // ==================================================
    // EXPORTS
    // ==================================================

    const exportsPath =
      path.join(

        __dirname,

        '../exports'

      );

    if (

      !fs.existsSync(
        exportsPath
      )

    ) {

      fs.mkdirSync(
        exportsPath,
        {
          recursive: true
        }
      );

    }

    // ==================================================
    // NOMBRE ARCHIVO
    // ==================================================

    const nombreArchivo =

      `${parametros.claveSujeto}_` +
      `${parametros.anio}T${parametros.trimestre}.FD1`;

    // ==================================================
    // RUTA XML
    // ==================================================

    const rutaXML =
      path.join(

        exportsPath,

        nombreArchivo

      );

    // ==================================================
    // GUARDAR XML
    // ==================================================

    fs.writeFileSync(

      rutaXML,

      xml,

      'utf8'

    );

    console.log(
      'XML GENERADO:',
      rutaXML
    );

    // ==================================================
    // VALIDAR XSD
    // ==================================================

    const xsdPath =
      path.join(

        __dirname,

        '../schemas/fd1.xsd'

      );

    console.log(
      'VALIDANDO XSD:',
      xsdPath
    );

    if (

      !fs.existsSync(
        xsdPath
      )

    ) {

      throw new Error(
        'NO EXISTE fd1.xsd'
      );

    }

    let validoXSD = true;

    let erroresXSD = [];

    try {

      await validator.validateXML(

        xml,

        xsdPath

      );

      console.log(
        '✅ XML VALIDO'
      );

    } catch (err) {

      validoXSD = false;

      erroresXSD =

        err.messages ||

        [err.message];

      console.error(
        '❌ ERROR XSD'
      );

      console.error(
        erroresXSD
      );

    }

    const reporteCompleto =
      errores.length === 0;

    // Un XML puede cumplir el XSD aunque se hayan excluido
    // operaciones que fallaron la validación previa.
    const valido =
      validoXSD &&
      reporteCompleto;

    const requiereRevision =
      !valido ||
      camposNoValidados.length > 0;

    if (

      validoXSD &&
      !reporteCompleto

    ) {

      console.warn(
        '⚠️ EL XML CUMPLE EL XSD, PERO EL REPORTE ESTÁ INCOMPLETO:',
        `${errores.length} registro(s) no pasaron la validación previa.`
      );

    }

    // ==================================================
    // RESPUESTA
    // ==================================================

    if (

      formato === 'texto'

    ) {

      return xml;

    }

    if (

      formato === 'base64'

    ) {

      return Buffer
        .from(xml)
        .toString('base64');

    }

    return {

      valido,

      validoXSD,

      reporteCompleto,

      requiereRevision,

      erroresXSD,

      errores,

      registrosInvalidos:
        errores,

      camposNoValidados,

      registrosValidos,

      resumenValidacion: {

        total:
          data.length,

        validos:
          registrosValidos.length,

        invalidos:
          errores.length,

        camposConFallback:
          camposNoValidados.length

      },

      total:
        data.length,

      procesados:
        registrosValidos.length,

      rechazados:
        errores.length,

      rutaXML,

      xml

    };


  } catch (err) {


    console.error(
      '❌ ERROR FD1'
    );

    console.error(err);

    throw err;


  } finally {


    client.release();


  }

}

module.exports = {

  generarReporteFD1_

};
